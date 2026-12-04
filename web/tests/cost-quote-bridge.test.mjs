// 원가 결과를 견적 화면으로 넘기는 다리 (기존 contract-quote-launcher.js GpuContractQuote → stores/quote.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mountAgentWorkspace } from '../src/lib/legacy/cost-agent-ui.js';

const storage = new Map();
globalThis.sessionStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) };
let loads = 0;
// 새로 고침을 흉내 내려고 매번 새 모듈로 읽는다
const bridge = async () => import('../src/stores/quote.js?load=' + (++loads));

test('cost source survives reload and invalidation removes saved results', async () => {
  storage.clear();
  const first = await bridge();
  first.acceptCost({ hourlyCost: '2.52', candidatePrice: '6.05' });
  const restored = await bridge();
  assert.equal(restored.quote.source.price, 6.05); assert.equal(restored.quote.source.cost, 2.52);
  assert.equal(restored.quote.source.id, first.quote.source.id);
  restored.invalidateCost();
  assert.equal((await bridge()).quote.source, null);
});

test('invalid results never become zero or retain an older import', async () => {
  storage.clear();
  const b = await bridge();
  for (const bad of [null, undefined, '', ' ', NaN, Infinity, -1]) {
    b.acceptCost({ hourlyCost: 2, candidatePrice: 5 });
    b.acceptCost({ hourlyCost: bad, candidatePrice: 6 }); assert.equal(b.quote.source, null);
  }
  b.acceptCost({ hourlyCost: 0, candidatePrice: 3 }); assert.equal(b.quote.source.cost, 0);
  b.acceptCost({ hourlyCost: 2, candidatePrice: 0 }); assert.equal(b.quote.source, null);
  storage.set('gpu-contract-cost-source-v1', 'broken json');
  assert.equal((await bridge()).quote.source, null);
});

// 업로드 완료 처리와 초기화 버튼을 실제로 거친다 (결과 변환 함수만이 아니라).
test('invoice completion publishes the exact quote source even after leaving the agent tab', async () => {
  storage.clear();
  const previous = { location: globalThis.location, matchMedia: globalThis.matchMedia };
  globalThis.location = { pathname: '/cost' }; globalThis.matchMedia = () => ({ matches: true });
  const nodes = new Map();
  for (const selector of ['[data-ca-drop]', '[data-ca-file]', '[data-ca-start]', '[data-ca-filename]',
    '.ca-start-footer > span', '[data-ca-model]', '[data-ca-gpu]']) {
    nodes.set(selector, { value: '', listeners: {}, classList: { add() {}, remove() {} },
      addEventListener(type, fn) { this.listeners[type] = fn; } });
  }
  const host = { innerHTML: '', querySelector: s => nodes.get(s) || null, scrollIntoView() {} };
  const b = await bridge(); b.acceptCost({ hourlyCost: 1, candidatePrice: 2 });
  const done = { step: 'DONE', simulation: { hourlyCost: '2.52', candidatePrice: '6.05' }, board: [], assumptions: {}, events: [] };
  try {
    mountAgentWorkspace({ host, onResult: r => b.acceptCost(r), onInvalidate: () => b.invalidateCost(),
      fetchImpl: async () => { assert.equal(b.quote.source, null); globalThis.location.pathname = '/discounts'; return { ok: true, json: async () => done }; } });
    const file = new Blob(['test invoice']); file.name = 'fixture.csv';
    nodes.get('[data-ca-file]').listeners.change({ target: { files: [file] } });
    await nodes.get('[data-ca-start]').listeners.click();
    assert.equal(b.quote.source.price, 6.05); assert.equal(b.quote.source.cost, 2.52);
    await host.onclick({ target: { closest: () => ({ hasAttribute: key => key === 'data-ca-reset' }) } });
    assert.equal(b.quote.source, null);
  } finally { for (const [k, v] of Object.entries(previous)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } }
});
