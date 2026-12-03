import assert from 'node:assert/strict';
import test from 'node:test';
import { saveCostReport } from '../src/stores/cost-report.js';
import { importRecentCost, investmentStore } from '../src/stores/investment.js';
import { reportBasis } from '../src/lib/report-sensitivity.js';

test('investment forms use only available invoice assumptions and invalidate results after replacement', () => {
  const basis = reportBasis({
    step: 'DONE', report_ready: true, assumptions: { model_name: 'B300' },
    simulation: { candidatePrice: '4', annualCost: '120000', costCompleteness: 'COMPLETE',
      appliedAssumptions: { gpuCount: 8, utilization: '0.75', annualOperatingCostUsd: '20000',
        acquisitionCostUsd: '500000', residualValueUsd: '0', depreciationYears: 5 } },
  });
  const { irr, decision } = investmentStore;
  saveCostReport(basis);
  for (const draft of [irr, decision]) {
    assert.equal(importRecentCost(draft), true);
    assert.deepEqual(draft.fields, { initial: 500000, salvage: 0, years: 5, price: 4, util: 75, gpu: 8, opex: 20000, target: '' });
    draft.result = { previous: true };
  }
  saveCostReport(null);
  assert.equal(irr.result, null);
  assert.equal(decision.result, null);
  const { investmentAssumptions, annualOpexUsd, annualDepreciationUsd, ...older } = basis;
  assert.equal(importRecentCost(decision, older), true);
  for (const key of ['opex','initial','salvage','years','target']) assert.equal(decision.fields[key], '');
});
