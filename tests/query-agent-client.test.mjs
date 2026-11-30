import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const static_ = new URL('../docker_erd_20261117/app/web/static/', import.meta.url);
const clientSource = fs.readFileSync(new URL('query-agent-client.js', static_), 'utf8');
const copilotSource = fs.readFileSync(new URL('spring-copilot.js', static_), 'utf8');

function loadClient(extra = {}) {
  const ctx = { TextDecoder, TextEncoder, URL, Intl, ...extra };
  vm.createContext(ctx);
  vm.runInContext(clientSource, ctx);
  return ctx;
}

/** SSE 응답을 일부러 이벤트 중간에서 잘라 여러 조각으로 보낸다. */
function sseResponse(events, { chunk = 7, ok = true, status = 200 } = {}) {
  const text = events.map(e => (typeof e === 'string' ? e : `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)).join('');
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return {
    ok, status,
    body: { getReader: () => ({ async read() {
      if (i >= bytes.length) return { done: true, value: undefined };
      const value = bytes.slice(i, i + chunk); i += chunk; return { done: false, value };
    } }) },
    async json() { return null; }
  };
}

const STREAM = [
  { type: 'start', thread_id: 't-1', new_thread: true },
  ': keepalive\n\n',
  { type: 'step', node: 'router', label: '질문 이해' },
  { type: 'token', text: 'H100 3년 약정은 ' },
  { type: 'token', text: '**41.7%** 저렴합니다.' },
  { type: 'metadata', route: 'sql', sources: [{ provider: 'AWS', source_type: 'official_api', url: 'https://pricing.us-east-1.amazonaws.com/x' }],
    collected_at: { min: '2026-11-30T03:10:00+00:00', max: '2026-11-30T03:10:00+00:00' }, sources_truncated: false },
  { type: 'done', route: 'sql', answer: 'H100 3년 약정은 **41.7%** 저렴합니다.' }
];

test('넘김 규칙: 범위 밖 되묻기만 넘기고, 답·데이터 없음·모델 없음은 BE 그대로', () => {
  const { GpuQueryAgent: q } = loadClient();
  assert.equal(q.shouldHandOff({ status: 'ANSWERED', clarificationFields: [] }), false);
  assert.equal(q.shouldHandOff({ status: 'NO_DATA' }), false);
  assert.equal(q.shouldHandOff({ status: 'NEEDS_CLARIFICATION', clarificationFields: ['modelId'] }), false);
  assert.equal(q.shouldHandOff({ status: 'NEEDS_CLARIFICATION', clarificationFields: [] }), false);
  for (const field of ['intent', 'contractType', 'countryCode', 'currency', 'providerIds', 'systemType', 'gpuCount']) {
    assert.equal(q.shouldHandOff({ status: 'NEEDS_CLARIFICATION', clarificationFields: [field] }), true, field);
  }
  assert.equal(q.shouldHandOff(null), false);
});

test('SSE를 조각으로 받아도 이벤트를 순서대로 읽고 대화 ID를 돌려준다', async () => {
  const { GpuQueryAgent: q } = loadClient();
  const steps = [], tokens = [], sent = [];
  const fetcher = async (path, options) => { sent.push({ path, body: JSON.parse(options.body) }); return sseResponse(STREAM); };
  const out = await q.ask('H100 3년 약정 할인율', null, { step: s => steps.push(s), token: t => tokens.push(t) }, fetcher);
  assert.deepEqual(sent, [{ path: '/query/v1/messages', body: { message: 'H100 3년 약정 할인율' } }]);
  assert.deepEqual(steps, ['질문 이해']);
  assert.equal(tokens.join(''), 'H100 3년 약정은 **41.7%** 저렴합니다.');
  assert.equal(out.threadId, 't-1');
  assert.equal(out.metadata.sources[0].provider, 'AWS');
  await q.ask('B200은?', 't-1', {}, async (p, o) => { sent.push(JSON.parse(o.body)); return sseResponse(STREAM); });
  assert.deepEqual(sent.at(-1), { message: 'B200은?', thread_id: 't-1' });
});

test('error 이벤트·끊긴 응답·HTTP 오류는 Error로', async () => {
  const { GpuQueryAgent: q } = loadClient();
  await assert.rejects(q.ask('x', null, {}, async () => sseResponse([{ type: 'start', thread_id: 't' },
    { type: 'error', code: 'LLM_UNAVAILABLE', message: '답변을 만드는 AI 서버에 연결하지 못했어요.' }])), /AI 서버에 연결하지/);
  await assert.rejects(q.ask('x', null, {}, async () => sseResponse([{ type: 'start', thread_id: 't' }])), /끝까지 오지/);
  await assert.rejects(q.ask('x', null, {}, async () => sseResponse([], { ok: false, status: 502 })), /조회에 실패/);
  await assert.rejects(q.ask('x', null, {}, async () => { throw new TypeError('network'); }), /연결하지 못했습니다/);
});

test('마크다운은 이스케이프하고 http(s) 링크만 남긴다', () => {
  const { GpuQueryAgent: q } = loadClient();
  const html = q.renderMarkdown('**최저** <script>x</script>\n| 사업자 | 가격 |\n|---|---:|\n| [AWS](https://aws.amazon.com) | $1 |\n[나쁜](javascript:alert(1))');
  assert.match(html, /<strong>최저<\/strong> &lt;script&gt;/);
  assert.match(html, /<table><thead><tr><th>사업자<\/th>/);
  assert.match(html, /<a href="https:\/\/aws.amazon.com\/" target="_blank" rel="noopener noreferrer">AWS<\/a>/);
  assert.doesNotMatch(html, /href="javascript:/);
  // URL 안의 **는 굵게 처리하지 않는다
  assert.match(q.renderMarkdown('[출처](https://x.example/a**b**c) **굵게**'), /href="https:\/\/x.example\/a\*\*b\*\*c".*<strong>굵게<\/strong>/);
});

test('출처·수집 시각을 KST로 그린다', () => {
  const { GpuQueryAgent: q } = loadClient();
  const html = q.renderSources(STREAM[5]);
  assert.match(html, /<b>AWS<\/b> · <a href="https:\/\/pricing.us-east-1.amazonaws.com\/x"[^>]*>공식 API<\/a>/);
  assert.match(html, /수집 시각 .*KST/);
  assert.equal(q.renderSources({ sources: [] }), '');
});

function setupCopilot({ springResults, agentResponses }) {
  const elements = new Map();
  const make = () => ({ children: [], textContent: '', innerHTML: '', value: '', scrollTop: 0, scrollHeight: 800,
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
    remove() {}, focus() {}, setAttribute() {}, addEventListener() {}, scrollIntoView() {},
    closest() { return {}; }, getClientRects() { return [{}]; } });
  for (const id of ['agentWelcome', 'agentReset', 'agentDesc', 'exQs', 'usageBox', 'agentSessionStatus', 'feed', 'askIn', 'askForm']) {
    elements.set('#' + id, make());
  }
  const springCalls = [], agentCalls = [];
  const ctx = { TextDecoder, TextEncoder, URL, Intl,
    $: s => elements.get(s), state: { hist: [] }, RENDER: {}, renderHist() {},
    esc: v => String(v ?? '').replaceAll('<', '&lt;'),
    document: { querySelectorAll: () => [], createElement: make },
    fetch: async (path, options) => { agentCalls.push(JSON.parse(options.body)); return agentResponses.shift(); },
    GpuSpringAnalysis: {
      async askPrice(text, _, session) { springCalls.push({ text, session }); return springResults.shift(); },
      async deleteAgentSession() {}, AgentSessionExpiredError: class extends Error {},
      sourcesForResult: () => [], sourceLink: () => null
    } };
  vm.createContext(ctx);
  vm.runInContext(clientSource, ctx);
  vm.runInContext(copilotSource, ctx);
  return { ctx, feed: elements.get('#feed'), springCalls, agentCalls, springResultsLeft: springResults };
}

test('패널: BE가 답하면 그대로, 범위 밖이면 query-agent로 넘기고 그 대화는 계속 query-agent', async () => {
  const f = setupCopilot({
    springResults: [
      { sessionId: 's1', status: 'ANSWERED', answer: 'H100 온디맨드 $2.50', results: [] },
      { sessionId: 's1', status: 'NEEDS_CLARIFICATION', answer: '현재 지원하는 계약은 온디맨드입니다.', clarificationFields: ['contractType'] }
    ],
    agentResponses: [sseResponse(STREAM), sseResponse(STREAM)]
  });
  await f.ctx.askSpringPrice('H100 온디맨드 가격');
  assert.equal(f.agentCalls.length, 0);
  assert.match(f.feed.children[1].innerHTML, /H100 온디맨드 \$2.50/);

  await f.ctx.askSpringPrice('그럼 3년 약정 할인율은?');
  assert.equal(f.springCalls.length, 2);
  assert.deepEqual(f.agentCalls[0], { message: '이전 질문: H100 온디맨드 가격\n이번 질문: 그럼 3년 약정 할인율은?' });
  assert.match(f.feed.children[3].innerHTML, /AI 분석.*<strong>41.7%<\/strong>.*출처·수집 시각/s);

  await f.ctx.askSpringPrice('B200은?');
  assert.equal(f.springCalls.length, 2);  // BE를 거치지 않는다
  assert.deepEqual(f.agentCalls[1], { message: 'B200은?', thread_id: 't-1' });

  await f.ctx.resetSpringCopilot();
  assert.equal(vm.runInContext('queryAgentThreadId', f.ctx), null);
});

test('패널: query-agent가 실패하면 BE의 되묻기 답을 보여 준다', async () => {
  const f = setupCopilot({
    springResults: [{ sessionId: 's1', status: 'NEEDS_CLARIFICATION', answer: '현재 지원하는 계약은 온디맨드입니다.', clarificationFields: ['contractType'] }],
    agentResponses: [sseResponse([], { ok: false, status: 502 })]
  });
  await f.ctx.askSpringPrice('H100 스팟 가격');
  assert.match(f.feed.children[1].innerHTML, /지원하는 계약은 온디맨드입니다.*AI 분석을 사용할 수 없어/s);
  assert.equal(vm.runInContext('queryAgentThreadId', f.ctx), null);  // 실패한 대화는 넘어가지 않은 것으로 둔다
});


test('스트림이 중간에 끊기면 안내 문구로, 연결은 닫는다', async () => {
  const { GpuQueryAgent: q } = loadClient();
  let cancelled = false, n = 0;
  const response = { ok: true, status: 200, body: { getReader: () => ({
    async read() { if (n++ === 0) return { done: false, value: new TextEncoder().encode('data: {"type":"start","thread_id":"t"}\n\n') }; throw new TypeError('network'); },
    async cancel() { cancelled = true; } }) } };
  await assert.rejects(q.ask('x', null, {}, async () => response), /중간에 끊겼습니다/);
  assert.equal(cancelled, true);
});

test('넘길 때 메시지는 1000자 안으로 자르고, 만료되면 알려 준다', async () => {
  const { GpuQueryAgent: q } = loadClient();
  const sent = [];
  const reply = { innerHTML: '' };
  await q.answer(reply, 'x'.repeat(900), { previous: 'y'.repeat(500),
    fetcher: async (p, o) => { sent.push(JSON.parse(o.body)); return sseResponse(STREAM); } });
  assert.equal(sent[0].message.length, 1000);
  const expired = [{ ...STREAM[0], expired: true, new_thread: true }, ...STREAM.slice(1)];
  await q.answer(reply, 'B200은?', { threadId: 'old', fetcher: async () => sseResponse(expired) });
  assert.match(reply.innerHTML, /이전 대화가 만료돼/);
});

test('패널: BE가 막은 질문은 다음에 넘길 때 맥락으로 붙이지 않는다', async () => {
  const f = setupCopilot({
    springResults: [{ sessionId: 's1', status: 'NEEDS_CLARIFICATION', answer: '온디맨드만', clarificationFields: ['contractType'] }],
    agentResponses: [sseResponse(STREAM)]
  });
  f.ctx.GpuSpringAnalysis.askPrice = async () => { throw new Error('비공개 원가나 협상 정보는 제외하고 공개가격만 질문하세요.'); };
  await f.ctx.askSpringPrice('원가 2달러면?');
  f.ctx.GpuSpringAnalysis.askPrice = async () => f.springResultsLeft.shift();
  await f.ctx.askSpringPrice('H100 스팟 가격');
  assert.deepEqual(f.agentCalls[0], { message: 'H100 스팟 가격' });
});
