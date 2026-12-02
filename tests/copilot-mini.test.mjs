import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../docker_erd_20261117/app/web/static/spring-copilot.js', import.meta.url), 'utf8');
function setup() {
  const elements = new Map(); let pageScrolls = 0; let mini = true; let visible = true;
  const make = () => ({ children: [], textContent: '', innerHTML: '', value: '', scrollTop: 0, scrollHeight: 800,
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
    remove() {}, focus() {}, setAttribute() {}, addEventListener() {},
    scrollIntoView() { pageScrolls++; }, closest() { return mini ? {} : null; },
    getClientRects() { return visible ? [{}] : []; } });
  for (const id of ['agentWelcome','agentReset','agentDesc','exQs','usageBox','agentSessionStatus','feed','askIn','askForm']) elements.set('#' + id, make());
  const pending = []; const calls = [];
  const ctx = { $: s => elements.get(s), state: { hist: [] }, RENDER: {}, renderHist() {},
    esc: v => String(v ?? '').replaceAll('<', '&lt;'),
    document: { querySelectorAll: () => [], createElement: make },
    // BE 조회는 패널에서 부르지 않는다. 불리면 테스트가 실패한다
    GpuSpringAnalysis: { askPrice() { throw new Error('BE agent-messages called'); } },
    GpuQueryAgent: {
      answer(reply, message, options) {
        calls.push({ message, threadId: options.threadId });
        return new Promise((resolve, reject) => pending.push({ resolve, reject, reply }));
      }
    } };
  vm.createContext(ctx); vm.runInContext(source, ctx);
  return { ctx, elements, pending, calls, get pageScrolls() { return pageScrolls; },
    minimize() { mini = false; visible = false; } };
}

test('mini replies keep the query-agent thread and only scroll the feed', async () => {
  const f = setup(); const feed = f.elements.get('#feed');
  const first = f.ctx.askCopilot('B300');
  assert.equal(feed.scrollTop, 800);
  await f.ctx.askCopilot('중복 전송'); assert.equal(f.calls.length, 1);
  f.pending[0].resolve({ threadId: 't-1' });
  await first;
  const next = f.ctx.askCopilot('미국은?');
  assert.deepEqual(f.calls[1], { message: '미국은?', threadId: 't-1' });
  f.pending[1].resolve({ threadId: 't-1' });
  await next;
  assert.equal(f.pageScrolls, 0); assert.equal(feed.children.length, 4);
});

test('a response after minimizing cannot scroll the underlying page', async () => {
  const f = setup(); const pending = f.ctx.askCopilot('H100'); f.minimize();
  f.pending[0].resolve({ threadId: 't-1' });
  await pending;
  assert.equal(f.pageScrolls, 0);
});

test('query-agent failure shows the error and keeps no thread', async () => {
  const f = setup(); const pending = f.ctx.askCopilot('H100 스팟 가격');
  f.pending[0].reject(new Error('AI 분석 서버에 연결하지 못했습니다.'));
  await pending;
  assert.equal(f.elements.get('#feed').children[1].textContent, 'AI 분석 서버에 연결하지 못했습니다.');
  assert.equal(vm.runInContext('queryAgentThreadId', f.ctx), null);
});

test('immediate form binding sends before workspace setup and preserves draft while busy', async () => {
  const f = setup(); const form = f.elements.get('#askForm'); const input = f.elements.get('#askIn');
  input.value = 'B300'; form.onsubmit({ preventDefault() {} });
  assert.equal(f.calls.length, 1); assert.equal(input.value, '');
  input.value = '작성 중인 다음 질문'; form.onsubmit({ preventDefault() {} });
  assert.equal(f.calls.length, 1); assert.equal(input.value, '작성 중인 다음 질문');
  f.pending[0].resolve({ threadId: 't-1' });
  await new Promise(resolve => setImmediate(resolve));
  f.ctx.resetCopilot();
  assert.equal(f.ctx.state.hist.length, 0);
  assert.equal(vm.runInContext('queryAgentThreadId', f.ctx), null);
  assert.equal(f.elements.get('#agentSessionStatus').textContent, '새 대화를 시작할 수 있습니다.');
});
