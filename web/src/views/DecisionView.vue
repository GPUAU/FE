<script setup>
import { vSectionEnter } from '../directives/workspaceMotion.js';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { investmentStore, investmentFields, importIrr, importRecentCost, asInput, dollars, percent } from '../stores/investment.js';
import { costReport } from '../stores/cost-report.js';
import { normalizeReportBasis } from '../lib/report-sensitivity.js';
import { saveContractHandoff } from '../stores/contract-handoff.js';
import { comparison, review, scenarios } from '../lib/investment-review.js';
import { marketCatalog } from '../lib/market-data.js';
import { fetchMarketOffers, mapMarketOffer } from '../lib/spring-market-client.js';
import { requestJson } from '../api/client.js';

const draft = investmentStore.decision;
const router = useRouter();
const models = computed(() => [...new Set(['B300','B200','GB300','H100','H200','GB200','VR200', draft.model].filter(Boolean))]);
const recentCost = computed(() => normalizeReportBasis(costReport()));
const report = computed(() => draft.result);
const message = ref('');
const stateLabels = { conflict: '충족 구간 없음', missing: '상한 입력 대기', conditional: '조건부 검토', available: '사용자 조건의 검토 구간' };
function calculate() {
  draft.result = null;
  try {
    const input = asInput(draft.fields);
    const snapshot = { input, model: draft.model, origin: draft.origin, costAnnual: draft.costBasis?.annualCostUsd ?? null,
      costComplete: draft.costBasis?.costConfirmed === true, missing: [], dependsOn: draft.costBasis ? ['cost'] : [] };
    const rates = draft.rates.map(v => v === '' ? null : Number(v)/100);
    const upper = draft.upper === '' ? null : Number(draft.upper);
    const rows = scenarios(input, rates, snapshot.costAnnual);
    draft.result = { snapshot, rates, upper, rows, review: review(snapshot, upper), calculatedAt: new Date().toISOString() };
    message.value = '가동률·IRR 비교 완료';
  } catch (e) { message.value = e.message; }
}
function useCost() {
  if (importRecentCost(draft)) message.value = '원가 보고서의 값을 가져왔습니다. 빈 투자 가정과 비교 가동률을 입력하세요.';
}
function edit(event) {
  if (['model','gpu','opex','initial','years','salvage'].includes(event.target.name)) draft.costBasis = null;
  draft.result = null;
  draft.origin = '가격 검토에서 직접 수정';
  message.value = '입력이 변경되었습니다. 가동률·IRR 비교를 다시 계산하세요.';
}
function applyRate(rate) {
  draft.fields.util = rate * 100;
  calculate();
}
function sendToIrr() {
  const state = investmentStore.irr;
  Object.assign(state, { fields: { ...draft.fields }, model: draft.model, modelId: '', scope: '', constraint: 'NONE', origin: '가격 검토에서 전달 · ' + draft.origin, costBasis: draft.costBasis, result: null });
  router.push('/bizcase');
}

function sendToForecast() {
  if (!report.value) return;
  const { input, model } = report.value.snapshot;
  saveContractHandoff({
    source: 'decision', model, priceUsd: input.price, gpuCount: input.gpu, utilization: input.util * 100,
    years: input.years, irr: { initial: input.initial, opex: input.opex, salvage: input.salvage, target: input.target * 100 },
  });
  router.push('/cost/forecast');
}

const market = ref([]);
const marketStatus = ref('');
const retry = ref(0);
const term = ref('ON_DEMAND');
const region = ref('');
const offer = ref('');
const terms = { ON_DEMAND:'온디맨드', SPOT:'스팟', '1_YEAR':'1년 약정', '3_YEAR':'3년 약정', OTHER:'기타 약정' };
watch(() => [draft.model, retry.value], async ([name], previous, onCleanup) => {
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  market.value = [];
  marketStatus.value = '저장된 가격 자료를 조회하고 있습니다…';
  try {
    const catalog = await marketCatalog();
    if (abort.signal.aborted) return;
    const model = catalog.models.find(m => m.name === name);
    const rows = model ? await fetchMarketOffers(path => requestJson(path, {signal:abort.signal}), { modelId:model.id, includeStale:'true' }) : [];
    if (abort.signal.aborted) return;
    market.value = rows.map(mapMarketOffer);
    marketStatus.value = '';
  } catch (e) { if (!abort.signal.aborted) marketStatus.value = e.message; }
}, { immediate:true });
const plans = computed(() => market.value.filter(row => row.term === term.value));
const regions = computed(() => [...new Set(plans.value.map(row => row.region).filter(Boolean))].sort());
const options = computed(() => plans.value.filter(row => !region.value || region.value === row.region));
watch(regions, values => { if (!values.includes(region.value)) region.value = ''; });
watch(options, values => { if (!values.some(row => String(row.id) === offer.value)) offer.value = values[0] ? String(values[0].id) : ''; }, {immediate:true});
const selected = computed(() => options.value.find(row => String(row.id) === offer.value));
const gap = computed(() => {
  const row = selected.value;
  if (!row) return null;
  return comparison(report.value?.snapshot.input.price, { normalized_price: row.price == null ? null : Number(row.price), observed_at: row.collected });
});
function sourceLink(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function download() {
  if (!report.value) return;
  const record = selected.value;
  const json = { version: 'frontend-review-1', ...report.value, comparison: record ? { record, calculation: gap.value } : null,
    simulation:null, limitations:['사용자 조건 검토이며 최종 추천 아님','경쟁 단가 동일 조건 판정 미연결','입력은 새로고침 시 소멸'] };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(json,null,2)], {type:'application/json'}));
  link.download = 'GPU_price_review.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
</script>
<template>
  <section id="v-decision" class="view"><div class="mc review">
    <div class="mc-intro"><div><div class="mc-kicker">PRICE REVIEW</div><h2>같은 가정으로, 끝까지 비교.</h2><p class="mc-subtle">원가를 가져오고 가동률별 수익성과 경쟁사 차이를 검토하세요.</p></div><span class="mc-chip">사용자 가정 · 브라우저 임시 보관</span></div>
    <nav class="review-flow" aria-label="가격 검토 순서"><RouterLink to="/cost">원가 입력</RouterLink><RouterLink to="/decision">가동률·가격 검토</RouterLink><RouterLink to="/bizcase">IRR 상세</RouterLink><RouterLink to="/cost/forecast">시뮬레이션</RouterLink></nav>
    <section v-section-enter class="mc-panel"><h3>공통 입력 가정</h3><p class="mc-subtle">{{ draft.origin }} · 연간 고정 가정</p>
      <div class="mc-actions"><button :disabled="!recentCost" @click="useCost">최근 원가 결과 가져오기</button><button :disabled="!investmentStore.irr.result" @click="importIrr(); message = '최근 IRR 입력을 가져왔습니다.'">최근 IRR 입력 가져오기</button></div>
      <p class="mc-subtle">가져오기를 누르면 아래 공통 입력을 덮어씁니다. 목표 IRR은 자본비용률과 별도 입력입니다. 새로고침하면 입력이 사라집니다.</p>
      <form @input="edit" @submit.prevent="calculate"><div class="mc-fields"><label class="mc-field">검토 GPU 모델<select v-model="draft.model" name="model"><option v-for="m in models" :key="m">{{ m }}</option></select></label>
        <label v-for="(title,key) in investmentFields" :key="key" class="mc-field">{{ title }}<input v-model="draft.fields[key]" :name="key" type="number" step="any" required></label>
        <label class="mc-field">사용자 가격 상한 (선택 · USD/GPU·시간)<input v-model="draft.upper" type="number" step="any"></label></div>
        <h3 class="review-subhead">비교할 가동률 시나리오</h3><p class="mc-subtle">검토할 유료 가동률을 직접 입력하세요. 비용·판매가격은 동일하게 고정합니다.</p>
        <div class="mc-fields"><label v-for="(label,i) in ['보수','기준','낙관']" :key="label" class="mc-field">{{ label }} 가동률 (%)<input v-model="draft.rates[i]" type="number" step="any" required></label></div>
        <div class="mc-actions"><button type="submit" class="primary">가동률·IRR 비교 계산</button></div>
      </form>
    </section>
    <p role="status" class="mc-status">{{ message }}</p>
    <template v-if="report">
      <section v-section-enter class="mc-panel"><h3>가동률별 결과 비교</h3><p class="mc-subtle">동일 투자비·운영비·판매가에서 가동률만 변경합니다. 연 8,760시간, 세전·무차입 기준입니다.</p>
        <div class="mc-tablebox" tabindex="0"><table><thead><tr><th v-for="h in ['가정 / 유료 가동률','연 매출','연 운영 현금흐름','연 IRR','목표 IRR 필요가','연간 환산 원가','선택']" :key="h">{{ h }}</th></tr></thead>
          <tbody><tr v-for="row in report.rows" :key="row.label"><td>{{ row.label }} · {{ percent(row.util) }}</td><td>{{ dollars(row.revenue) }}</td><td>{{ dollars(row.cash) }}</td>
            <td>{{ row.irr.value == null ? row.irr.reason : percent(row.irr.value) + (row.meets ? ' · 충족' : ' · 미충족') }}</td><td>{{ dollars(row.minimum) }}</td><td>{{ dollars(row.costUnit) }}</td><td><button @click="applyRate(row.util)">이 가동률 적용</button></td></tr></tbody></table></div>
      </section>
      <section v-section-enter class="mc-panel"><h3>추천 검토 범위와 미충족 사유</h3><span class="mc-chip">{{ stateLabels[report.review.state] }}</span>
        <div class="mc-kpis review-kpis"><div class="mc-kpi"><span>필요 하한</span><strong>{{ dollars(report.review.lower) }}</strong></div>
          <div class="mc-kpi"><span>사용자 가격 상한</span><strong>{{ report.upper == null ? '미입력' : dollars(report.upper) }}</strong></div>
          <div class="mc-kpi emphasis"><span>사용자 조건 검토 구간</span><strong>{{ report.review.interval ? report.review.interval.map(dollars).join(' ~ ') : stateLabels[report.review.state] }}</strong><small>USD / GPU·시간</small></div></div>
        <div class="mc-note"><b>계산 근거</b>목표 연 IRR {{ percent(report.snapshot.input.target) }} 필요가 {{ dollars(report.review.irrFloor) }} · 선택 가동률 {{ percent(report.snapshot.input.util) }} · 후보가격 IRR {{ percent(report.review.irr.value) }}</div>
        <h4>입력 조건 점검</h4><ul><li v-for="reason in report.review.reasons" :key="reason">{{ reason }}</li></ul><p class="mc-note warn">{{ report.review.marketStatus }}</p>
      </section>
    </template>
    <section v-section-enter class="mc-panel"><h3>경쟁사 가격과 차이 비교</h3><p class="mc-subtle">선택 모델의 저장 상품을 참고 비교합니다. 경쟁 상품과 내 상품의 조건을 함께 확인하세요.</p>
      <p v-if="marketStatus" role="status">{{ marketStatus }}</p>
      <div v-else class="mc-fields"><label class="mc-field">경쟁 상품 과금 방식<select v-model="term"><option v-for="(label,key) in terms" :key="key" :value="key">{{ label }}</option></select></label>
        <label class="mc-field">경쟁 상품 리전<select v-model="region"><option value="">전체</option><option v-for="r in regions" :key="r">{{ r }}</option></select></label>
        <label class="mc-field full">비교할 저장 상품 ({{ options.length }}개)<select v-model="offer"><option v-if="!options.length" value="">선택 조건의 가격 자료 없음</option><option v-for="row in options" :key="row.id" :value="String(row.id)">{{ row.provider }} · {{ row.product }} · {{ row.region }} · {{ row.gpus }} GPU · {{ dollars(row.price) }}</option></select></label></div>
      <template v-if="selected"><div class="mc-kpis review-kpis"><div class="mc-kpi"><span>내 후보가격</span><strong>{{ dollars(report?.snapshot.input.price) }}</strong></div><div class="mc-kpi"><span>경쟁 상품 참고 단가</span><strong>{{ dollars(selected.price) }}</strong></div>
        <div class="mc-kpi"><span>후보 − 경쟁 단가</span><strong>{{ dollars(gap.delta) }}</strong><small>{{ gap.percent == null ? '양쪽 가격 필요' : gap.percent.toFixed(2) + '%' }}</small></div></div>
        <p class="mc-note warn">{{ gap.reasons.join(' · ') }}</p><details><summary>선택 상품의 조건과 출처</summary><p>{{ selected.model }} · {{ selected.provider }} · {{ selected.product }} · {{ selected.gpus }} GPU · {{ selected.region }} · {{ selected.contract }} · 수집 {{ selected.collected || '미확인' }}</p>
          <a v-if="sourceLink(selected.source)" :href="sourceLink(selected.source)" target="_blank" rel="noopener noreferrer">가격 출처</a></details></template>
      <button type="button" @click="retry++">저장 데이터 다시 조회</button>
    </section>
    <section v-section-enter class="mc-panel"><h3>같은 가정으로 다음 분석</h3><p class="mc-subtle">계산한 판매가격, GPU 수량, 가동률과 투자 가정을 다음 분석에 전달합니다.</p>
      <div class="mc-actions"><button :disabled="!report" @click="sendToIrr">이 가정으로 IRR 상세 보기</button>
        <button :disabled="!report" @click="sendToForecast">이 가정으로 시뮬레이션 열기</button><button :disabled="!report" @click="download">검토 결과 JSON 저장</button></div>
    </section>
  </div></section>
</template>
