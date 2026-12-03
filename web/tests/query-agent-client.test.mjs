import test from 'node:test';
import assert from 'node:assert/strict';

// 기존 static/query-agent-client.js 테스트를 lib/query-agent.js 에 맞춰 옮겼다.
// Copilot 패널(spring-copilot.js) 테스트는 CopilotPanel.vue·stores/copilot.js 로 바뀌어 옮기지 않았다.
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import AnswerMarkdown from '../src/components/copilot/AnswerMarkdown.js';
import * as queryAgent from '../src/lib/query-agent.js';
const loadClient = () => ({ GpuQueryAgent: queryAgent });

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

test('마크다운은 이스케이프하고 http(s) 링크만 남긴다', async () => {
  const { GpuQueryAgent: q } = loadClient();
  const render = text => renderToString(createSSRApp({ render: () => h(AnswerMarkdown, { text }) }));
  const html = await render('**최저** <script>x</script>\n| 사업자 | 가격 |\n|---|---:|\n| [AWS](https://aws.amazon.com) | $1 |\n[나쁜](javascript:alert(1))');
  assert.match(html, /<strong>최저<\/strong> &lt;script&gt;/);
  assert.match(html, /<table><thead><tr><th>사업자<\/th>/);
  assert.match(html, /<a href="https:\/\/aws.amazon.com\/" target="_blank" rel="noopener noreferrer">AWS<\/a>/);
  assert.doesNotMatch(html, /href="javascript:/);
  // URL 안의 **는 굵게 처리하지 않는다
  assert.match(await render('[출처](https://x.example/a**b**c) **굵게**'), /href="https:\/\/x.example\/a\*\*b\*\*c".*<strong>굵게<\/strong>/);
});

test('출처·수집 시각을 KST로 그린다', () => {
  const { GpuQueryAgent: q } = loadClient();
  const { items, when } = q.describeSources(STREAM[5]);
  assert.deepEqual(items, [{ provider: 'AWS', href: 'https://pricing.us-east-1.amazonaws.com/x', label: '공식 API' }]);
  assert.match(when, /KST/);
  assert.deepEqual(q.describeSources({ sources: [] }).items, []);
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

test('메시지 한도는 1000자이고, 만료된 대화는 expired 로 알려 준다', async () => {
  const { GpuQueryAgent: q } = loadClient();
  assert.equal(q.MAX_MESSAGE, 1000);  // stores/copilot.js 가 이 길이로 잘라 보낸다
  const expired = [{ ...STREAM[0], expired: true, new_thread: true }, ...STREAM.slice(1)];
  const out = await q.ask('B200은?', 'old', {}, async () => sseResponse(expired));
  assert.equal(out.expired, true);
  assert.equal(out.threadId, 't-1');
});

test('done releases the reader even when the SSE transport stays open', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"type":"done","answer":"완료"}\n\n'));
    },
    cancel() { cancelled = true; },
  });
  const result = await queryAgent.ask('test', null, {}, async () => new Response(stream));
  assert.equal(result.answer, '완료');
  assert.equal(cancelled, true);
});
