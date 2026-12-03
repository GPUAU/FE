import { reactive, watch } from 'vue';
import { normalizeReportBasis } from '../lib/report-sensitivity.js';
import { costReport } from './cost-report.js';

export const investmentFields = {
  initial: '초기 투자금 (USD)', years: '분석 기간 (년 · 정수)', opex: '연간 현금 운영비 (USD)', gpu: 'GPU 수',
  util: '유료 가동률 (%)', salvage: '말기 잔존가치 (USD)', target: '목표 IRR (%)', price: '판매가격 (USD/GPU·시간)',
};

export const emptyInvestment = () => Object.fromEntries(Object.keys(investmentFields).map(key => [key, '']));
export const investmentStore = reactive({
  irr: { fields: emptyInvestment(), modelId: '', model: '', origin: '직접 입력 가정', costBasis: null, constraint: 'NONE', scope: '', result: null },
  decision: { fields: emptyInvestment(), model: 'B300', rates: ['', '', ''], upper: '', result: null, costBasis: null, origin: '직접 입력 · 원가 완전성 미확인' },
});

export function asInput(fields) {
  return Object.fromEntries(Object.keys(investmentFields).map(key => [
    key, fields[key] === '' || fields[key] == null ? null : Number(fields[key]) / (['target','util'].includes(key) ? 100 : 1),
  ]));
}
export const dollars = value => value == null || !Number.isFinite(Number(value)) ? '—'
  : '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const percent = value => value == null ? '산출 불가' : (Number(value) * 100).toFixed(2) + '%';

export function importIrr() {
  const { irr, decision } = investmentStore;
  if (!irr.result) return;
  Object.assign(decision, {
    fields: { ...irr.fields }, model: irr.model, costBasis: irr.costBasis, origin: 'IRR 입력에서 가져옴',
    result: null, upper: '', rates: ['', '', ''],
  });
}


export function importRecentCost(draft, report = costReport()) {
  const basis = normalizeReportBasis(report);
  if (!basis) return false;
  Object.assign(draft, {
    model: basis.model, result: null, costBasis: basis, origin: '청구서 원가 보고서에서 가져옴',
    fields: { ...emptyInvestment(), gpu: basis.gpuCount, util: basis.utilization, price: basis.proposalUsd,
      opex: basis.annualOpexUsd ?? '', initial: basis.investmentAssumptions?.initial ?? '',
      salvage: basis.investmentAssumptions?.salvage ?? '', years: basis.investmentAssumptions?.years ?? '' },
  });
  if ('modelId' in draft) Object.assign(draft, { modelId: '', constraint: 'NONE', scope: '' });
  if ('rates' in draft) Object.assign(draft, { rates: ['', '', ''], upper: '' });
  return true;
}

// A replaced or cleared invoice must invalidate calculated results on either investment route.
watch(costReport, () => {
  for (const draft of [investmentStore.irr, investmentStore.decision]) {
    if (draft.costBasis) {
      Object.assign(draft, { costBasis: null, result: null, origin: '원가 보고서 변경 · 입력을 다시 확인하세요.' });
    }
  }
}, { flush: 'sync' });
