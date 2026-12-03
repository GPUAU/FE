// 원가 결과를 견적 화면으로 넘기는 다리 (기존 contract-quote-launcher.js GpuContractQuote → stores/quote.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beginInvoice, resetInvoice, setInvoiceMounted } from '../src/stores/invoice.js';
import { quote } from '../src/stores/quote.js';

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
  let finish;
  const originalFetch = globalThis.fetch;
  const done = { id: 'session-1', step: 'DONE', simulation: { hourlyCost: '2.52', candidatePrice: '6.05' }, board: [], assumptions: {}, events: [] };
  try {
    globalThis.fetch = () => new Promise(resolve => { finish = () => resolve({ ok: true, json: async () => done }); });
    setInvoiceMounted(true);
    const running = beginInvoice([new File(['invoice'], 'fixture.csv')]);
    assert.equal(quote.source, null);
    setInvoiceMounted(false);
    finish();
    await running;
    assert.equal(quote.source.price, 6.05);
    assert.equal(quote.source.cost, 2.52);
    const stale = beginInvoice([new File(['invoice'], 'fixture.csv')]);
    resetInvoice();
    finish();
    await stale;
    assert.equal(quote.source, null);
  } finally {
    globalThis.fetch = originalFetch;
    resetInvoice();
  }
});
