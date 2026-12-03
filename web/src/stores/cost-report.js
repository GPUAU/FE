import { shallowRef } from 'vue';

// 청구서 분석 결과 보고서의 제안가 근거. '제안가 × 수익성 분석' 탭이 읽는다 (기존 cost-workspace.js 의 report).
const reportKey = 'gpuau.report-sensitivity.v1';

const report = shallowRef(null);
try { report.value = JSON.parse(sessionStorage.getItem(reportKey)); } catch { /* 브라우저 저장소는 없어도 된다 */ }

export const costReport = () => report.value;

export function saveCostReport(basis) {
  report.value = basis;
  try {
    if (basis) sessionStorage.setItem(reportKey, JSON.stringify(basis));
    else sessionStorage.removeItem(reportKey);
  } catch { /* 같은 탭 안에서는 메모리 값으로 넘긴다 */ }
}
