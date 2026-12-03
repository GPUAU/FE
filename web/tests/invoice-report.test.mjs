import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createServer } from 'vite';
import { fxBasis, priceFigures, sheetOverrides, summaryTone } from '../src/lib/invoice-report.js';

const session = {
  id: 'report-1', step: 'DONE', report_ready: true,
  assumptions: { model_name: 'H100', gpu_count: 32, utilization: 0.7, confirmed: true, target_rate: 0.2, fx_krw_per_usd: 1350 },
  simulation: { hourlyCost: '1.396', candidatePrice: '1.7449', annualCost: '273931' },
  market: { min: 3.43, median: 6.19, max: 15.98, candidate: 1.7449, count: 50, providers: 6 },
  terms: [{ years: 5, discount_rate: 0.3, price: 1.2214 }],
  approval: { verdict: '재검토', findings: [{ level: '재검토', message: '전력 단가', reason: '<사유>' }] },
  sheet: { cells: { gpu_count: { key: 'gpu_count', value: 16, unit: '장', status: 'filled' } } },
  board: [{ key: 'ASSUMPTIONS', status: 'DONE' }, { key: 'REVIEW', status: 'WARNING' }],
  summary: ['자동 검증 6/7'],
};

test('invoice figures reconcile after currency conversion and rounding', () => {
  const f = priceFigures(session);
  assert.deepEqual([f.cost, f.margin, f.price], [1.4, 0.34, 1.74]);
  assert.equal(f.costWon + f.marginWon, f.priceWon);
  assert.equal(f.rows[1].diff, -0.18);
  assert.equal(fxBasis(session.assumptions).value, '1,350원/달러');
  assert.equal(summaryTone(session.summary[0], session), 'bad');
  assert.deepEqual(Object.keys(sheetOverrides(session)), ['gpu_count']);
});

test('the Vue invoice result renders changed assumptions, findings, loss and report actions', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom' });
  try {
    const { default: view } = await server.ssrLoadModule('/src/components/cost/InvoiceResult.vue');
    const render = s => renderToString(createSSRApp(view, { session: s }));
    const html = await render(session);
    for (const text of ['<strong>$1.74</strong>', '2,356원', '5년 계약가가 원가보다 $0.18',
      '−49%', '32장', '<s>16장</s>', '진행 사유: &lt;사유&gt;', '승인 보고서 PDF 저장',
      '견적 근거서 엑셀 다운로드', '수익성 분석으로 이어서 검토']) assert.ok(html.includes(text), text);
    const empty = await render({ step: 'DONE', simulation: {} });
    assert.ok(empty.includes('비교할 공개 가격이 없습니다.'));
    assert.ok(!empty.includes('수익성 분석으로 이어서 검토'));
    assert.ok(!empty.includes('견적 근거서 엑셀 다운로드'));
  } finally {
    await server.close();
  }
});
