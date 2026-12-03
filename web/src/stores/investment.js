import { reactive } from 'vue';

export const investmentFields = {
  initial: '초기 투자금 (USD)', years: '분석 기간 (년 · 정수)', opex: '연간 현금 운영비 (USD)', gpu: 'GPU 수',
  util: '유료 가동률 (%)', salvage: '말기 잔존가치 (USD)', target: '목표 IRR (%)', price: '판매가격 (USD/GPU·시간)',
};

export const emptyInvestment = () => Object.fromEntries(Object.keys(investmentFields).map(key => [key, '']));
export const investmentStore = reactive({
  irr: { fields: emptyInvestment(), modelId: '', model: '', constraint: 'NONE', scope: '', result: null },
  decision: { fields: emptyInvestment(), model: 'B300', rates: ['', '', ''], upper: '', result: null, origin: '직접 입력 · 원가 완전성 미확인' },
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
    fields: { ...irr.fields }, model: irr.model, origin: 'IRR 입력에서 가져옴',
    result: null, upper: '', rates: ['', '', ''],
  });
}
