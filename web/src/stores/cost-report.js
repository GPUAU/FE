// 청구서 분석 결과 보고서의 제안가 근거. '제안가 × 수익성 분석' 탭이 읽는다 (기존 cost-workspace.js 의 report).
const reportKey = 'gpuau.report-sensitivity.v1';

let report = null;
try { report = JSON.parse(sessionStorage.getItem(reportKey)); } catch { /* 브라우저 저장소는 없어도 된다 */ }

export const costReport = () => report;

export function saveCostReport(basis) {
  report = basis;
  try {
    if (basis) sessionStorage.setItem(reportKey, JSON.stringify(basis));
    else sessionStorage.removeItem(reportKey);
  } catch { /* 같은 탭 안에서는 메모리 값으로 넘긴다 */ }
}

// 제안가 × 수익성 분석에서 고른 계약 기간·계약가를 장기계약 시뮬레이션 탭으로 넘긴다 (기존 cost-workspace.js handoff).
// 새로고침해도 한 번은 적용되도록 세션 저장소에 두고, 꺼내면 지운다.
const handoffKey = 'gpuau.contract-handoff.v1';

export function saveContractHandoff(value) {
  try {
    if (value) sessionStorage.setItem(handoffKey, JSON.stringify(value));
    else sessionStorage.removeItem(handoffKey);
  } catch { /* 저장소를 쓸 수 없으면 넘김 없이 연다 */ }
}

export function takeContractHandoff() {
  let value = null;
  try { value = JSON.parse(sessionStorage.getItem(handoffKey)); } catch { /* 없으면 그대로 연다 */ }
  saveContractHandoff(null);
  return value;
}
