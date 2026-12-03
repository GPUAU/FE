<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { marketCatalog } from '../lib/market-data.js';
import { marketChoices, simulateIrr, reviewRangeError } from '../lib/investment-review.js';
import { apiGet } from '../api/client.js';
import { investmentStore, investmentFields, importIrr, importRecentCost, asInput, dollars, percent } from '../stores/investment.js';

import { costReport } from '../stores/cost-report.js';
import { normalizeReportBasis } from '../lib/report-sensitivity.js';

const recentCost = computed(() => normalizeReportBasis(costReport()));
const links = [
  ['/cost', 'calculator', '원가·제안가 점검', '입력 가정으로 손익과 제안가 계산'],
  ['/dashboard', 'bar-chart-line', '시장별 GPU 가격 비교', 'GPU 인스턴스 클라우드 · GPU 전문 클라우드'],
  ['/trend', 'graph-up-arrow', '가격 추이와 관측 이력', '저장된 가격과 변화 시점 확인'],
];
const router = useRouter();
const draft = investmentStore.irr;
const models = ref([]);
const scopes = ref([]);
const loading = ref(false);
const message = ref('');
const scopeMessage = ref('');
let ticket = 0;
const controller = new AbortController();
onBeforeUnmount(() => { ticket++; controller.abort(); });
async function loadModels() {
  message.value = '';
  try {
    const catalog = await marketCatalog();
    if (controller.signal.aborted) return;
    models.value = catalog.models;
    if (draft.model && !draft.modelId) draft.modelId = String(models.value.find(m => m.name === draft.model)?.id ?? '');
  } catch (e) { message.value = e.message; }
}
onMounted(loadModels);
watch(() => [draft.modelId, draft.fields.gpu, draft.constraint], async ([id, gpu, constraint], prev, onCleanup) => {
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const saved = draft.scope;
  scopes.value = [];
  draft.scope = '';
  scopeMessage.value = '';
  if (!id || !Number.isInteger(Number(gpu)) || Number(gpu) <= 0 || constraint === 'NONE') return;
  scopeMessage.value = '비교 조건 조회 중';
  try {
    const data = await apiGet('/api/v1/market/summaries?' + new URLSearchParams({modelId:id, gpuCount:gpu}), {signal: abort.signal});
    if (abort.signal.aborted) return;
    scopes.value = marketChoices(data.groups);
    if (scopes.value.some(item => item.value === saved)) draft.scope = saved;
    scopeMessage.value = scopes.value.length ? '동일 조건 시장 선택' : '비교 가능한 저장 가격 없음';
  } catch (e) { if (!abort.signal.aborted) scopeMessage.value = e.message; }
}, {immediate:true});
function useCost() {
  if (!importRecentCost(draft)) return;
  ticket++;
  loading.value = false;
  draft.modelId = String(models.value.find(model => model.name === draft.model)?.id ?? '');
  message.value = '원가 보고서의 값을 가져왔습니다. 나머지 투자 가정을 입력하세요.';
}
function invalidate(event) {
  draft.origin = '사용자가 직접 수정한 가정';
  if (['model','gpu','opex','initial','years','salvage'].includes(event.target.name)) draft.costBasis = null;
  draft.result = null;
  if (investmentStore.decision.origin === 'IRR 입력에서 가져옴') investmentStore.decision.result = null;
  ticket++;
  loading.value = false;
  message.value = '입력이 변경되었습니다. IRR을 다시 계산하세요.';
}
async function calculate() {
  const version = ++ticket;
  const costBasis = draft.costBasis;
  draft.result = null;
  loading.value = true;
  message.value = 'IRR 계산 중…';
  try {
    const response = await simulateIrr(asInput(draft.fields), draft.modelId, {
      constraint: draft.constraint, filters: draft.scope ? JSON.parse(draft.scope) : null,
    }, controller.signal);
    if (ticket !== version) return;
    if (costBasis !== draft.costBasis) {
      message.value = '원가 보고서가 변경되었습니다. 가정을 확인하고 IRR을 다시 계산하세요.';
      return;
    }
    if (!response?.candidateResults?.length || !response.targetPrice || !response.marketReference) throw new Error('서버의 IRR 계산 결과를 확인할 수 없습니다.');
    draft.result = response;
    draft.model = models.value.find(m => String(m.id) === draft.modelId)?.name;
    message.value = '';
  } catch (e) { if (ticket === version) message.value = e.message; }
  finally { if (version === ticket) loading.value = false; }
}
function toReview() { importIrr(); router.push('/decision'); }
function safeLink(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}
const constraints = {NONE:'시장 상한 미적용', MINIMUM:'동일 조건 최저가', MEDIAN:'동일 조건 중앙값', MAXIMUM:'동일 조건 최고가'};
const targets = {NOT_EVALUATED:'미평가', NO_FEASIBLE_PRICE:'상한 이하에서 목표 IRR 충족 가격 없음', IRR_UNAVAILABLE:'산출 불가'};
</script>
<template>
  <section id="v-bizcase" class="view"><div class="mv v02-calc">
    <p class="mv-note">Spring이 입력 가정으로 계산합니다. 결과는 서버에 저장하지 않습니다.</p>
    <p id="irrProvenance" class="mv-note">{{ draft.origin }} · <RouterLink to="/cost">원가 화면</RouterLink>에서 청구서 분석을 완료하면 원가 가정을 가져올 수 있습니다.
      <button v-if="recentCost" class="mv-btn" type="button" @click="useCost">최근 원가 결과 가져오기</button></p>
    <form id="v02IrrForm" @input="invalidate" @change="invalidate" @submit.prevent="calculate"><section class="mv-controls">
      <div class="mv-filterline"><label>GPU 모델<select id="irrModel" name="model" v-model="draft.modelId" required><option value="">GPU 모델 선택</option><option v-for="m in models" :key="m.id" :value="String(m.id)">{{ m.name }}</option></select></label>
        <label v-for="(title,key) in investmentFields" :key="key">{{ title }}<input v-model="draft.fields[key]" :name="key" type="number" :step="['gpu','years'].includes(key) ? 1 : 'any'" required></label>
        <label>시장 기준가 상한<select v-model="draft.constraint"><option v-for="(label,key) in constraints" :key="key" :value="key">{{ label }}</option></select></label>
        <label v-if="draft.constraint !== 'NONE'">동일 조건 시장<select v-model="draft.scope" required><option value="">{{ scopeMessage || '동일 조건 시장 선택' }}</option><option v-for="row in scopes" :key="row.value" :value="row.value">{{ row.label }}</option></select></label>
      </div><button class="mv-btn primary" :disabled="loading || !models.length">IRR·목표가격 계산</button>
      <button v-if="message && !models.length" type="button" class="mv-btn" @click="loadModels">GPU 모델 다시 조회</button>
    </section></form><p role="status">{{ message }}</p>
    <section v-if="draft.result" class="mv-note" id="v02IrrResult"><h3>입력 가정에 따른 결과</h3>
      <p v-if="!draft.costBasis?.costConfirmed" class="v02-warning">원가 완전성 미확인 · 누락 운영비가 있으면 IRR이 과대평가될 수 있습니다.</p>
      <div class="v02-results"><div>입력 판매가격 IRR<strong>{{ percent(draft.result.candidateResults[0].irr) }}</strong></div>
        <div>목표 IRR 기준가격<strong>{{ draft.result.targetPrice.amount == null ? (targets[draft.result.targetPrice.status] || '산출 불가') : dollars(draft.result.targetPrice.amount) + ' / GPU·시간' }}</strong></div></div>
      <p>적용 판매가격 {{ dollars(draft.fields.price) }} · 목표 IRR {{ draft.fields.target }}% · 가동률 {{ draft.fields.util }}%</p>
      <p>Spring 계산 · {{ draft.result.formulaVersion }} · {{ draft.result.marketReference.status === 'OK' ? '선택한 시장 기준가 ' + dollars(draft.result.marketReference.amount) : draft.result.marketReference.status === 'NOT_REQUESTED' ? '시장 상한 미적용' : '동일 조건 시장가격 미확보' }}</p>
      <details v-if="draft.result.marketScenarios?.length"><summary>시장 기준가별 IRR</summary><ul><li v-for="s in draft.result.marketScenarios" :key="s.type">{{ constraints[s.type] }} {{ dollars(s.price) }} · {{ percent(s.irr) }}</li></ul>
        <ul><template v-for="source in draft.result.marketReference.sources" :key="source.evidenceId || source.sourceUrl"><li v-if="safeLink(source.sourceUrl)"><a :href="safeLink(source.sourceUrl)" rel="noopener noreferrer" target="_blank">{{ source.sourceName || '출처 원문' }}</a></li></template></ul></details>
      <p>CF₀ = −투자금. 매년 CF = 판매가격 × GPU 수 × 8,760 × 가동률 − 현금 운영비. 마지막 해에 잔존가치를 한 번 더합니다. 세금·운전자본은 제외합니다.</p>
      <details><summary>연도별 현금흐름 (USD)</summary><table class="mv-table"><thead><tr><th>연도</th><th>현금흐름</th></tr></thead><tbody><tr v-for="cf in draft.result.candidateResults[0].cashFlows" :key="cf.year"><td>{{ cf.year }}</td><td>{{ dollars(cf.amount) }}</td></tr></tbody></table></details>
      <button type="button" class="mv-btn primary" :disabled="Boolean(reviewRangeError(asInput(draft.fields)))" @click="toReview">가동률·가격 검토로 연결</button>
      <p v-if="reviewRangeError(asInput(draft.fields))" class="v02-warning">{{ reviewRangeError(asInput(draft.fields)) }}</p>
    </section>
  </div>
  <section id="portalNext" class="portal-next" aria-label="다음 업무 바로가기">
    <div class="portal-next-heading"><span>관련 업무</span><h2>시나리오의 가정을 더 구체적으로.</h2></div>
    <div class="portal-next-grid"><RouterLink v-for="[to,icon,title,description] in links" :key="to" :to="to">
      <span class="bi-icon" :style="{ '--bi': 'url(/static/icons/' + icon + '.svg)' }" aria-hidden="true"></span>
      <div><b>{{ title }}</b><p>{{ description }}</p></div><span aria-hidden="true">↗</span>
    </RouterLink></div>
  </section></section>
</template>
