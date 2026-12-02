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

function setupCopilot({ agentResponses }) {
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
    GpuSpringAnalysis: { async askPrice(text) { springCalls.push(text); return null; } } };
  vm.createContext(ctx);
  vm.runInContext(clientSource, ctx);
  vm.runInContext(copilotSource, ctx);
  return { ctx, feed: elements.get('#feed'), springCalls, agentCalls };
}

test('패널: 모든 질문을 query-agent로 보내고 대화를 이어 간다(BE agent-messages는 부르지 않음)', async () => {
  const f = setupCopilot({ agentResponses: [sseResponse(STREAM), sseResponse(STREAM)] });
  await f.ctx.askCopilot('H100 온디맨드 가격');
  assert.deepEqual(f.agentCalls[0], { message: 'H100 온디맨드 가격' });
  assert.match(f.feed.children[1].innerHTML, /AI 분석.*<strong>41.7%<\/strong>.*출처·수집 시각/s);

  await f.ctx.askCopilot('B200은?');
  assert.deepEqual(f.agentCalls[1], { message: 'B200은?', thread_id: 't-1' });
  assert.equal(f.springCalls.length, 0);

  f.ctx.resetCopilot();
  assert.equal(vm.runInContext('queryAgentThreadId', f.ctx), null);
});

test('패널: query-agent가 실패하면 오류 문구를 보여 주고 대화는 시작하지 않은 것으로 둔다', async () => {
  const f = setupCopilot({ agentResponses: [sseResponse([], { ok: false, status: 502 })] });
  await f.ctx.askCopilot('H100 스팟 가격');
  assert.match(f.feed.children[1].textContent, /AI 분석 서버의 조회에 실패했습니다/);
  assert.equal(f.springCalls.length, 0);
  assert.equal(vm.runInContext('queryAgentThreadId', f.ctx), null);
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

test('메시지는 1000자 안으로 자르고, 만료되면 알려 준다', async () => {
  const { GpuQueryAgent: q } = loadClient();
  const sent = [];
  const reply = { innerHTML: '' };
  await q.answer(reply, 'x'.repeat(1500), {
    fetcher: async (p, o) => { sent.push(JSON.parse(o.body)); return sseResponse(STREAM); } });
  assert.equal(sent[0].message.length, 1000);
  const expired = [{ ...STREAM[0], expired: true, new_thread: true }, ...STREAM.slice(1)];
  await q.answer(reply, 'B200은?', { threadId: 'old', fetcher: async () => sseResponse(expired) });
  assert.match(reply.innerHTML, /이전 대화가 만료돼/);
});
