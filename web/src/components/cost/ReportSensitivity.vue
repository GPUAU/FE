<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  forecastReport, HOURS_YEAR, KRW_PER_EOK, missingReportDetails,
  normalizeReportBasis, reportBasis, reportHeatmapPrices, reportSessionIdFromLink, sameReportBasis,
} from '../../lib/report-sensitivity.js';
import { costReport, saveCostReport } from '../../stores/cost-report.js';
import { saveContractHandoff } from '../../stores/contract-handoff.js';

const router = useRouter();
const basis = ref(normalizeReportBasis(costReport()));
const amountFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const priceFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const quoteFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reviewPriceFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const usd = value => value == null ? '—' : '$' + (value > 0 && value < 0.0001 ? value.toPrecision(3) : priceFormat.format(value));
const pct = value => value == null ? '—' : amountFormat.format(value) + '%';
const termLabel = years => years ? years + '년 계약가' : '온디맨드';
const termPrice = years => years ? basis.value.termPrices?.[years] ?? null : basis.value.proposalUsd;
const availableTerms = [0, 3, 5];
const selectedPrice = ref(basis.value?.proposalUsd ?? null);
const priceInput = ref(null);
const priceText = ref('');
const exactPriceHint = computed(() => selectedPrice.value > 0 && Number(priceText.value) !== selectedPrice.value
  ? '계산 단가 ' + selectedPrice.value + ' USD/GPU·시간' : undefined);
function formatPrice() {
  if (selectedPrice.value > 0) priceText.value = reviewPriceFormat.format(selectedPrice.value);
}
function selectPrice(value) {
  selectedPrice.value = value;
  formatPrice();
}
function enterPrice(event) {
  priceText.value = event.target.value;
  selectedPrice.value = event.target.valueAsNumber;
}
function resetPrice() {
  selectPrice(basis.value.proposalUsd);
  priceInput.value?.focus();
}
formatPrice();

const reviewMarginKey = 'gpuau.review-margin-pct.v1';
const margin = ref('30');
const badMarginInput = ref(false);
try { margin.value = sessionStorage.getItem(reviewMarginKey) ?? '30'; } catch { /* Optional preference. */ }
const hasTarget = computed(() => !badMarginInput.value && margin.value !== '' && Number(margin.value) >= 0 && Number(margin.value) < 100);
const invalidMargin = computed(() => badMarginInput.value || (margin.value !== '' && !hasTarget.value));
function enterMargin(event) {
  margin.value = event.target.value;
  badMarginInput.value = event.target.validity.badInput;
  if (invalidMargin.value) return;
  try { sessionStorage.setItem(reviewMarginKey, margin.value); } catch { /* Optional preference. */ }
}
const scenario = computed(() => ({
  ...basis.value, targetMarginRate: hasTarget.value ? Number(margin.value) / 100 : null, targetMarginInferred: false,
}));
const valid = computed(() => basis.value && selectedPrice.value > 0 &&
  Number.isFinite(selectedPrice.value * basis.value.gpuCount * HOURS_YEAR * (basis.value.fx ?? 1)));
const rates = computed(() => [...new Set([30,40,50,60,70,80,90,100,basis.value.utilization])].sort((a,b) => a-b));
const heatRates = computed(() => [...new Set([...Array.from({length: 15}, (_, i) => 100 - i * 5), basis.value.utilization])].sort((a,b) => b-a));
const series = computed(() => rates.value.map(rate => forecastReport(scenario.value, selectedPrice.value, rate)));
const firstNonnegative = computed(() => series.value.findIndex(point => point.profit >= 0));
const grid = computed(() => reportHeatmapPrices(basis.value, selectedPrice.value));
const heatmap = computed(() => heatRates.value.map(rate => ({
  rate, points: grid.value.map(price => forecastReport(scenario.value, price, rate)),
})));
const unit = computed(() => basis.value.fx ? '억 원' : 'USD');

function amount(value) {
  if (value == null) return '—';
  const display = basis.value.fx ? value * basis.value.fx / KRW_PER_EOK : value;
  if (display !== 0 && Math.abs(display) < 0.005) return (display < 0 ? '−' : '+') + '<0.01';
  return amountFormat.format(display);
}
function signedAmount(value) {
  const label = amount(value);
  return value > 0 && !label.startsWith('+') ? '+' + label : label;
}
function minQuote(value) {
  if (!Number.isFinite(value)) return '—';
  const cents = value * 100;
  return '$' + quoteFormat.format(Math.ceil(cents - Number.EPSILON * cents) / 100);
}
function tone(point) {
  if (point.profit < 0) return 'profit-loss';
  return point.meetsTarget ? 'profit-target' : 'profit-nonnegative';
}
function status(point) {
  if (point.profit < 0) return '영업손실';
  if (point.meetsTarget) return '목표 달성';
  if (point.profit === 0) return '손익분기';
  return hasTarget.value ? '목표 미달' : '영업흑자';
}
function pin(price) {
  if (price === basis.value.proposalUsd) return '보고서 제안가';
  const years = [3,5].find(n => termPrice(n) === price);
  return years ? termLabel(years) : '';
}
const measures = computed(() => [
  {label: '연 매출 (' + unit.value + ')', value: p => amount(p.revenue)},
  {label: '연 EBITDA (' + unit.value + ')', value: p => amount(p.ebitda)},
  {label: '연간 감가상각비 (' + unit.value + ')', value: () => amount(basis.value.annualDepreciationUsd)},
  {label: '연 영업이익 (' + unit.value + ')', value: p => amount(p.profit), rowClass: 'profit-row'},
  {label: '영업이익률', value: p => pct(p.margin), rowClass: 'margin-row'},
  {label: '손익분기 임대가', value: p => minQuote(p.breakEvenPrice)},
  {label: '목표 임대가', value: p => minQuote(p.targetPrice)},
]);

const restoreLink = ref('');
const restoring = ref(false);
const restoreStatus = ref('');
let request;
onBeforeUnmount(() => request?.abort());
async function restore(sessionId, focusPrice = false) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const original = basis.value;
  restoreStatus.value = '';
  if (!sessionId) {
    restoreStatus.value = '이 사이트의 보고서 PDF 또는 엑셀 링크를 입력해 주세요.';
    return;
  }
  restoring.value = true;
  try {
    const res = await fetch('/agent/v1/agent/sessions/' + encodeURIComponent(sessionId), { cache: 'no-store', signal: controller.signal });
    if (!res.ok) throw new Error('원본 완료 보고서를 불러오지 못했습니다. 보고서 링크를 확인해 주세요.');
    const recovered = reportBasis(await res.json());
    if (!sameReportBasis(original, recovered)) throw new Error('현재 표에 적용한 보고서와 조건이 다릅니다.');
    if (missingReportDetails(recovered)) throw new Error('완료 보고서에서 연간 운영비 또는 감가상각비를 확인할 수 없습니다.');
    if (!controller.signal.aborted) {
      basis.value = recovered;
      saveCostReport(recovered);
      if (focusPrice) {
        await nextTick();
        priceInput.value?.focus({ preventScroll: true });
      }
    }
  } catch (error) {
    if (!controller.signal.aborted) restoreStatus.value = error.message;
  } finally { if (request === controller) restoring.value = false; }
}
watch(costReport, value => {
  request?.abort();
  restoring.value = false;
  restoreStatus.value = '';
  const next = normalizeReportBasis(value);
  const changed = !sameReportBasis(basis.value, next);
  basis.value = next;
  if (changed) {
    restoreLink.value = '';
    selectPrice(next?.proposalUsd ?? null);
  }
  if (missingReportDetails(next) && next.sessionId) restore(next.sessionId);
}, { immediate: true });

function simulate(years) {
  const price = termPrice(years);
  saveContractHandoff({
    years, priceUsd: price ?? selectedPrice.value, priceSource: price == null ? 'review' : 'term',
    model: basis.value.model, gpuCount: basis.value.gpuCount, utilization: basis.value.utilization,
  });
  router.push('/cost/forecast');
}
</script>

<template>
  <div class="shell report-sensitivity">
    <section v-if="!basis" class="panel controls">
      <h2>적용할 청구서 보고서가 없습니다</h2>
      <p class="hint">청구서 분석을 완료한 뒤 결과 화면에서 ‘제안가 × 수익성 분석 보기’를 선택하세요.</p>
      <p class="report-empty-action"><RouterLink to="/cost">청구서 분석으로 이동</RouterLink></p>
    </section>
    <template v-else>
      <section class="panel controls" aria-labelledby="report-conditions-title">
        <h2 id="report-conditions-title">검토 조건</h2>
        <div class="price-basis" role="group" aria-label="가격 기준">
          <span class="report-field-label">가격 기준</span>
          <div class="price-basis-options">
            <button v-for="term in availableTerms" :key="term" type="button" :data-term="term" :disabled="termPrice(term) == null"
              :title="termPrice(term) == null ? '보고서에 이 계약 기간의 가격이 없습니다' : undefined"
              :aria-pressed="termPrice(term) != null && termPrice(term) === selectedPrice" @click="selectPrice(termPrice(term))">
              <span>{{ termLabel(term) }}</span><b>{{ usd(termPrice(term)) }}</b>
            </button>
          </div>
          <p class="hint">{{ availableTerms.some(term => termPrice(term) === null) ? '계약 기간별 가격이 없는 보고서입니다. 청구서 분석을 다시 완료하면 3년·5년 계약가로도 볼 수 있습니다.' : '선택한 가격으로 아래 표와 히트맵을 다시 계산합니다.' }}</p>
        </div>
        <div class="core-fields report-fields">
          <div><span class="report-field-label">GPU 모델</span><p id="reportModel">{{ basis.model }}</p></div>
          <div><label for="reportPrice">검토 판매가</label><div class="number-field"><input id="reportPrice" ref="priceInput" type="number" min="0" step="any" required
            :value="priceText" :title="exactPriceHint" :aria-invalid="!valid" aria-describedby="reportPriceSource reportPriceError" @input="enterPrice" @blur="formatPrice"><span>USD/GPU·시간</span></div></div>
          <div><label for="reviewMargin">검토 목표 영업이익률</label><div class="number-field"><input id="reviewMargin" type="number" min="0" step="any"
            :value="margin" :aria-invalid="invalidMargin || undefined" aria-describedby="reviewMarginHint reviewMarginError" @input="enterMargin"><span>%</span></div>
            <p id="reviewMarginHint" class="hint">색상 판정과 목표 임대가에 적용합니다.</p><p id="reviewMarginError" :hidden="!invalidMargin" class="error" role="alert">0% 이상 100% 미만으로 입력하세요.</p>
          </div>
        </div>
        <div class="report-source"><p id="reportPriceSource" class="hint">보고서 제안가 {{ usd(basis.proposalUsd) }} · GPU {{ amountFormat.format(basis.gpuCount) }}대 · 기준 과금 가동률 {{ pct(basis.utilization) }}
          <template v-if="basis.targetMarginRate != null && !basis.targetMarginInferred"> · 보고서 가격 산정 영업이익률 {{ pct(basis.targetMarginRate * 100) }}</template></p>
          <button v-if="!availableTerms.some(term => termPrice(term) === selectedPrice)" class="reset" @click="resetPrice">보고서 제안가 적용</button></div>
        <p v-if="!valid" id="reportPriceError" class="error" role="alert">0보다 큰 검토 임대단가를 입력하세요.</p>
      </section>
      <div v-if="valid" id="dashboard">
        <section class="panel section" aria-labelledby="sensitivity-title">
          <div class="section-head"><div><h2 id="sensitivity-title">가동률별 매출·영업이익</h2><p>검토 임대단가를 유지한 채 과금 가동률을 바꿔 봅니다.</p></div>
            <span class="bep-chip" :class="{'bep-unreachable': series[0].breakEven > 100}">{{ series[0].breakEven <= 100 ? '손익분기 가동률 ' + pct(series[0].breakEven) : '가동률 100%에서도 손익분기 미달' }}</span></div>
          <div class="table-scroll" tabindex="0" role="region" aria-label="과금 가동률별 연간 손익">
            <table class="sensitivity-table" :style="{'--rate-columns': rates.length}">
              <caption class="sr-only">검토 임대단가의 가동률별 연간 손익</caption>
              <thead><tr><th scope="col">과금 가동률</th>
                <th v-for="(rate,i) in rates" :key="rate" scope="col" :class="{'bep-column': i === firstNonnegative}">{{ pct(rate) }}
                  <small v-if="i === firstNonnegative" class="quote-pin bep-pin">{{ series[i].profit === 0 ? '손익분기' : '첫 흑자 구간' }}</small>
                  <small v-if="rate === basis.utilization" class="quote-pin">보고서 기준</small>
                </th></tr></thead>
              <tbody><tr v-for="measure in measures" :key="measure.label" :class="measure.rowClass"><th scope="row">{{ measure.label }}</th>
                <td v-for="(point,i) in series" :key="rates[i]" :class="[measure.rowClass && tone(point), {'bep-column': i === firstNonnegative}]">{{ measure.value(point) }}</td></tr>
                <tr class="profit-status"><th scope="row">가동률별 손익</th>
                  <td v-for="(point,i) in series" :key="rates[i]" class="profit-fill" :class="[tone(point), {'bep-column': i === firstNonnegative}]">{{ status(point) }}</td></tr></tbody>
            </table>
          </div>
          <details v-if="missingReportDetails(basis)" class="method"><summary>완료 보고서에서 상세값 채우기</summary>
            <form @submit.prevent="restore(reportSessionIdFromLink(restoreLink.trim(), $event.target.ownerDocument.location.origin), true)">
              <label for="restoreReportLink">보고서 PDF 또는 엑셀 링크</label>
              <div class="number-field"><input id="restoreReportLink" v-model="restoreLink" required></div>
              <p class="hint">청구서 분석 완료 화면의 보고서 다운로드 링크를 복사해 붙여 넣으세요.</p>
              <button class="reset" type="submit" :disabled="restoring">상세값 가져오기</button>
              <p class="hint" role="status">{{ restoring ? '완료 보고서에서 상세값을 가져오고 있습니다.' : restoreStatus }}</p>
            </form>
          </details>
          <details class="method"><summary>가동률별 매출·영업이익 계산식</summary><dl class="equations">
            <div class="equation"><dt>연간 과금 GPU 시간</dt><dd>{{ amountFormat.format(basis.gpuCount) }}대 × 8,760시간 × 과금 가동률</dd></div>
            <div class="equation"><dt>연 매출</dt><dd>검토 임대단가 × 연간 과금 GPU 시간</dd></div>
            <div class="equation"><dt>연 EBITDA</dt><dd>연 매출 − 보고서 연간 운영비</dd></div>
            <div class="equation"><dt>연 영업이익</dt><dd>연 매출 − 보고서 연 총원가 ({{ amount(basis.annualCostUsd) }} {{ unit }})</dd></div>
            <div class="equation"><dt>영업이익률</dt><dd>연 영업이익 ÷ 연 매출 × 100</dd></div>
            <div class="equation"><dt>손익분기 임대가</dt><dd>보고서 연 총원가 ÷ 연간 과금 GPU 시간</dd></div>
            <div class="equation"><dt>목표 임대가</dt><dd>손익분기 임대가 ÷ (1 − {{ hasTarget ? pct(Number(margin)) : '검토 목표 영업이익률' }})</dd></div>
          </dl><p class="hint">보고서에 산정된 운영비·감가상각비·연 총원가를 모든 가동률에 동일하게 적용합니다. 최소 임대가는 센트 단위로 올림합니다.</p></details>
        </section>
        <section class="panel section" aria-labelledby="heatmap-title">
          <div class="section-head"><div><h2 id="heatmap-title">임대단가 × 가동률 히트맵</h2><p>각 칸은 연 영업이익입니다. 열 제목을 선택하면 해당 단가가 가동률별 매출·영업이익 표에 적용됩니다.</p></div></div>
          <ul class="profit-legend" aria-label="영업이익 색상 기준"><li class="profit-fill profit-loss">영업손실</li>
            <li class="profit-fill profit-nonnegative">손익분기 이상{{ hasTarget ? ' · 목표 미달' : '' }}</li>
            <li v-if="hasTarget" class="profit-fill profit-target">목표 이익률 {{ margin }}% 달성</li></ul>
          <div class="table-scroll" role="region" tabindex="0" aria-label="임대단가와 가동률별 연간 영업이익">
            <table class="heatmap-table"><caption class="sr-only">가동률과 임대단가별 연 영업이익 ({{ unit }})</caption>
              <thead><tr><th scope="col">가동률 · {{ unit }}</th>
                <th v-for="price in grid" :key="price" scope="col" :class="{'heat-current': price === selectedPrice}"><button type="button" :data-price="price" :aria-pressed="price === selectedPrice" @click="selectPrice(price)">
                  {{ usd(price) }}<small v-if="pin(price)" class="quote-pin">{{ pin(price) }}</small></button></th></tr></thead>
              <tbody><tr v-for="row in heatmap" :key="row.rate"><th scope="row">{{ pct(row.rate) }}<small v-if="row.rate === basis.utilization" class="quote-pin">보고서 기준</small></th>
                <td v-for="(point,i) in row.points" :key="grid[i]" class="profit-fill" :class="[tone(point), {'heat-current': grid[i] === selectedPrice}]"
                  :title="point.margin == null ? status(point) : '영업이익률 ' + pct(point.margin) + ' · ' + status(point)">{{ signedAmount(point.profit) }}</td></tr></tbody>
            </table>
          </div>
          <details class="method"><summary>히트맵 계산식</summary><dl class="equations">
            <div class="equation"><dt>각 칸의 연 영업이익</dt><dd>열의 단가 × GPU 수 × 8,760시간 × 행의 과금 가동률 − 보고서 연 총원가</dd></div>
            <div class="equation"><dt>손익분기 가동률</dt><dd>보고서 연 총원가 ÷ (검토 임대단가 × GPU 수 × 8,760시간) × 100</dd></div>
          </dl><p class="hint">{{ basis.fx ? '보고서 환율(1달러 = ' + amountFormat.format(basis.fx) + '원)을 적용해 억 원 단위로 표시합니다.' : '보고서 통화인 USD로 표시합니다.' }}</p></details>
        </section>
        <section class="panel section handoff" aria-labelledby="handoff-title">
          <div class="section-head"><div><h2 id="handoff-title">다음 단계 · 장기계약 시뮬레이션</h2><p>계약 기간을 고르면 그 기간의 계약가로 시장 단가 변동 시뮬레이션을 엽니다. GPU 수와 기준 가동률도 함께 넘어가고, 화면 사용 방법 안내부터 열립니다.</p></div></div>
          <div class="handoff-actions"><button v-for="years in [3,5]" :key="years" class="handoff-go" :data-simulate="years" @click="simulate(years)">
            <span>{{ years }}년 계약 시뮬레이션</span><b>{{ termPrice(years) == null ? '검토 판매가' : termLabel(years) }} {{ usd(termPrice(years) ?? selectedPrice) }}</b><i aria-hidden="true">→</i>
          </button></div>
        </section>
      </div>
    </template>
  </div>
</template>
<style scoped src="./report-sensitivity.css"></style>
