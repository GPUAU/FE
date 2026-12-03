import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastReport, missingReportDetails, normalizeReportBasis, normalizeTermPrices, reportBasis, reportHeatmapPrices,
  reportSessionIdFromLink, sameReportBasis } from
  '../docker_erd_20261117/app/web/static/gpuaas-simulator/report-sensitivity.mjs';

const session = {
  id: 'cost-report-1', step: 'DONE', report_ready: true,
  assumptions: { model_name: 'GB200 NVL72', utilization: 0.8, gpu_count: 72, target_rate: 0.25, contact: 'omitted' },
  simulation: {
    candidatePrice: '5.1254321', annualCost: '1892160.0', hourlyCost: '3.75',
    costCompleteness: 'INCOMPLETE', pricingMethod: 'REVENUE_MARGIN',
    appliedAssumptions: { gpuCount: 72, utilization: '0.75', inputFxKrwPerUsd: '1450',
      annualOperatingCostUsd: '1192160', annualStraightLineDepreciationUsd: '700000' }
  }
};

test('report handoff uses the final server assumptions and keeps only analytical values', () => {
  assert.deepEqual(reportBasis(session), {
    model: 'GB200 NVL72', proposalUsd: 5.1254321, annualCostUsd: 1892160,
    gpuCount: 72, utilization: 75, fx: 1450, incomplete: true, sessionId: 'cost-report-1', targetMarginInferred: false,
    annualOpexUsd: 1192160, annualDepreciationUsd: 700000, targetMarginRate: 0.25, termPrices: null
  });
  assert.equal(reportBasis({ ...session, step: 'REPORT' }), null);
  assert.equal(reportBasis({ ...session, simulation: { ...session.simulation, annualCost: null } }), null);
  assert.equal(reportBasis({ ...session, simulation: { ...session.simulation, candidatePrice: '0' } }), null);
});

test('one known cost component is enough to recover the other from the annual total', () => {
  const basis = reportBasis({ ...session, simulation: { ...session.simulation, appliedAssumptions: {
    ...session.simulation.appliedAssumptions, annualOperatingCostUsd: null
  } } });
  assert.equal(basis.annualOpexUsd, 1192160);
  assert.equal(missingReportDetails(basis), false);
});

test('an older snapshot can recover the implied margin without inventing its cost breakdown', () => {
  const basis = normalizeReportBasis({ model: 'H100', proposalUsd: 2.5, annualCostUsd: 8760 * 0.8 * 2,
    gpuCount: 1, utilization: 80 });
  assert.ok(Math.abs(basis.targetMarginRate - 0.2) < 1e-12);
  assert.equal(basis.targetMarginInferred, true);
  assert.equal(basis.annualOpexUsd, null);
  assert.equal(missingReportDetails(basis), true);
  assert.equal(forecastReport(basis, 2.5, 40).targetPrice, 5);
});

test('recovery accepts only same-origin report links and checks the original calculation basis', () => {
  const origin = 'https://example.test';
  const path = '/agent/v1/agent/sessions/cost-report-1/report.html';
  assert.equal(reportSessionIdFromLink(origin + path + '?print=1', origin), 'cost-report-1');
  assert.equal(reportSessionIdFromLink(path.replace('.html', '.xlsx'), origin), 'cost-report-1');
  assert.equal(reportSessionIdFromLink('https://other.test' + path, origin), null);
  assert.equal(reportSessionIdFromLink('/api/v1/agent/sessions/cost-report-1', origin), null);
  const basis = reportBasis(session);
  assert.equal(sameReportBasis({ ...basis, sessionId: null }, basis), true);
  assert.equal(sameReportBasis(basis, { ...basis, gpuCount: 8 }), false);
  assert.equal(sameReportBasis(basis, { ...basis, sessionId: 'different' }), false);
});

test('legacy assumptions and USD-only reports work without inferred FX', () => {
  const { appliedAssumptions, ...simulation } = session.simulation;
  const basis = reportBasis({ ...session, simulation });
  assert.equal(basis.utilization, 80);
  assert.equal(basis.fx, null);
  assert.equal(basis.annualOpexUsd, null);
  assert.equal(forecastReport(basis, 5, 80).ebitda, null);
  assert.equal(normalizeReportBasis({ ...basis, gpuCount: 0 }), null);
});

test('profit varies with billed hours while reported annual cost stays fixed', () => {
  const basis = reportBasis(session);
  const low = forecastReport(basis, 5, 50);
  const high = forecastReport(basis, 5, 90);
  const threshold = forecastReport(basis, 5, 60);
  assert.equal(low.revenue, 1576800);
  assert.equal(high.profit, 946080);
  assert.equal(low.profit, -315360);
  assert.equal(low.ebitda, 384640);
  assert.equal(low.breakEvenPrice, 6);
  assert.equal(low.targetPrice, 8);
  assert.equal(threshold.breakEven, 60);
  assert.equal(threshold.profit, 0);
  assert.equal(forecastReport({ ...basis, annualCostUsd: 1892160.0000004 }, 5, 60).profit, 0);
  assert.equal(forecastReport(basis, 5, 0).margin, null);
});

test('the report markup is converted to a revenue margin before pricing against it', () => {
  const basis = reportBasis({ ...session, simulation: { ...session.simulation, pricingMethod: 'COST_MARKUP' } });
  assert.equal(basis.targetMarginRate, 0.2);
  assert.equal(forecastReport(basis, 5, 50).targetPrice, 7.5);
});

test('a confirmed report margin classifies results at and above the target, including serialized report values', () => {
  const basis = reportBasis({ ...session,
    assumptions: { model_name: 'H100', target_rate: 0.25 },
    simulation: { ...session.simulation, candidatePrice: '3.531666475265', annualCost: '593998.047808',
      appliedAssumptions: { gpuCount: 32, utilization: '0.8' } }
  });
  assert.equal(forecastReport(basis, basis.proposalUsd, 60).profit, 0);
  assert.equal(forecastReport(basis, basis.proposalUsd, 70).meetsTarget, false);
  assert.equal(forecastReport(basis, basis.proposalUsd, 80).meetsTarget, true);
  assert.equal(forecastReport(basis, basis.proposalUsd, 90).meetsTarget, true);
  assert.equal(forecastReport(basis, 3.53, 80).meetsTarget, false);
});

test('an estimated margin does not create a target for the comparison colors', () => {
  const basis = reportBasis({ ...session, assumptions: { ...session.assumptions, target_rate: null },
    simulation: { ...session.simulation, estimatedMarginRate: 0.25 } });
  assert.equal(basis.targetMarginInferred, true);
  assert.ok(forecastReport(basis, 8, 80).margin > 25);
  assert.equal(forecastReport(basis, 8, 80).meetsTarget, false);
});

test('the heatmap always includes both the exact report proposal and the current review price', () => {
  const basis = reportBasis(session);
  const prices = reportHeatmapPrices(basis, 15.39);
  assert.ok(prices.includes(basis.proposalUsd) && prices.includes(15.39));
  assert.deepEqual([...new Set(prices)].sort((a, b) => a - b), prices);
  assert.ok(prices.every((price) => Number.isFinite(price) && price > 0));
  assert.ok(prices.at(-1) >= basis.annualCostUsd / (basis.gpuCount * 8760 * 0.5));
});

test('contract-term prices travel with the report so 3- and 5-year prices can be analysed', () => {
  const basis = reportBasis({ ...session, terms: [
    { years: 3, discount_rate: 0.1, price: '4.6128889' }, { years: 5, discount_rate: 0.25, price: 3.844 }
  ] });
  assert.deepEqual(basis.termPrices, { 3: 4.6128889, 5: 3.844 });
  // sessionStorage에서 다시 읽은 객체 형태도 같은 값으로 맞춘다
  assert.deepEqual(normalizeReportBasis(JSON.parse(JSON.stringify(basis))).termPrices, { 3: 4.6128889, 5: 3.844 });
  assert.deepEqual(normalizeTermPrices([{ years: 3, price: 0 }, { years: 'x', price: 2 }, { years: 5, price: 2 }]), { 5: 2 });
  assert.equal(normalizeTermPrices(undefined), null);
  assert.equal(normalizeTermPrices([]), null);
});
