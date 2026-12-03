<script setup>
import { vSectionEnter } from '../directives/workspaceMotion.js';
import { openOffer } from '../stores/evidence.js';
// 사업자 비교 (#/dashboard, #/dashboard/general|specialist[/aws-oracle]). 기존 research-workspace.js dashboard().
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import FxPrice from '../components/FxPrice.vue';
import RegionPicker from '../components/RegionPicker.vue';
import ModelTabs from '../components/catalog/ModelTabs.vue';
import { countryLabel, downloadCSV, isNumeric as valid, kstTime, money, priceOrder, termLabels, valueOrUnknown as val } from '../lib/format.js';
import { marketSnapshot } from '../lib/market-data.js';
import { providerGroups } from '../lib/providers.js';
import { leavePair, pairState as P } from '../stores/research.js';

const route = useRoute();
const snapshot = shallowRef(null), error = ref('');
async function load() {
  error.value = '';
  try { snapshot.value = await marketSnapshot(); } catch (e) { error.value = e.message; }
}
load();
onBeforeUnmount(leavePair);

watch(() => route.params.rest, rest => {
  const [group, preset] = rest || [];
  if (group === 'general' && preset === 'aws-oracle') Object.assign(P, { providers: ['AWS', 'Oracle'], regions: ['ALL', 'ALL'], picks: ['', ''] });
  if (group && group !== P.group) { P.group = group === 'specialist' ? 'specialist' : 'general'; P.regions = ['ALL', 'ALL']; P.picks = ['', '']; }
}, { immediate: true });

const candidates = computed(() => snapshot.value?.comparison.candidates || []);
const groupProviders = computed(() => providerGroups[P.group].providers);
// 다른 시장으로 바꾸면 그 시장의 기본 두 사업자로 맞춘다.
watch(groupProviders, providers => { P.providers = P.providers.map((p, i) => providers.includes(p) ? p : providerGroups[P.group].defaultPair[i]); }, { immediate: true });

const pools = computed(() => P.providers.map(p => candidates.value.filter(r => r.model_name === P.model && r.contract_type === P.term && r.provider_name === p)));
watch(pools, available => {
  if (!snapshot.value) return;
  available.forEach((rows, i) => {
    if (P.regions[i] !== 'ALL' && !rows.some(r => r.region_code === P.regions[i])) P.regions[i] = 'ALL';
  });
});
const choices = computed(() => pools.value.map((rows, i) => rows.filter(r => P.regions[i] === 'ALL' || r.region_code === P.regions[i]).sort((a, b) => priceOrder(a.display_price, b.display_price, false))));
// 관측값이 없는 상품도 서로 다른 오퍼로 선택할 수 있어야 한다.
const pickKey = row => row.observation_id == null ? 'offer:' + row.offer_id : String(row.observation_id);
const picked = computed(() => choices.value.map((rows, i) => rows.find(r => pickKey(r) === P.picks[i]) || rows[0]));

function regionOptions(rows) {
  const byRegion = new Map();
  for (const row of rows) {
    if (!row.region_code) continue;
    const region = String(row.region_code);
    if (!byRegion.has(region)) byRegion.set(region, new Set());
    const country = String(row.country_code || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(country) && !['ZZ', 'XX'].includes(country)) byRegion.get(region).add(country);
  }
  return [['ALL', '전체'], ...[...byRegion.keys()].sort().map(region => [region, ([...byRegion.get(region)].map(countryLabel).join(' / ') || '국가 미확인') + ' · ' + region])];
}
const offerOptions = rows => rows.length
  ? rows.map(r => [pickKey(r), `${r.original_product_name} · ${r.commitment_months ? r.commitment_months + '개월 · ' : ''}${r.contract_type === 'commitment' && !['해당 없음', 'NOT_APPLICABLE'].includes(r.payment_option) ? (r.payment_option || r.contract_product_type) + ' · ' : ''}${money(r.display_price)}`])
  : [['', '확보된 상품 없음']];

// 요약 줄 (기존 pairOverview)
const cheapest = computed(() => choices.value.map(rows => rows.find(row => valid(row.display_price))));
const prices = computed(() => cheapest.value.map(row => row ? Number(row.display_price) : null));
const comparable = computed(() => prices.value.every(price => price !== null));
const difference = computed(() => comparable.value ? Math.abs(prices.value[0] - prices.value[1]) : null);
const differenceNote = computed(() => !comparable.value ? '양쪽 가격이 있어야 계산 가능' : difference.value === 0 ? '두 최저 단가가 같습니다'
  : P.providers[prices.value[0] < prices.value[1] ? 0 : 1] + ' 쪽이 낮음 · USD / GPU·시간');

function gap(i) {
  const values = picked.value.map(r => r && valid(r.display_price) ? Number(r.display_price) : null);
  if (values.some(v => v === null)) return null;
  const diff = values[i] - values[1 - i], pct = values[1 - i] ? Math.round(Math.abs(diff) / values[1 - i] * 100) : null;
  if (diff === 0) return { text: `${P.providers[1 - i]} 대비 같은 단가` };
  return { dir: diff < 0 ? 'low' : 'high', text: `${P.providers[1 - i]} 대비 ${money(Math.abs(diff))}${pct != null ? ` (${pct}%)` : ''} ${diff < 0 ? '낮음' : '높음'}` };
}

const fields = [
  ['상품명', r => r.original_product_name], ['리전 / 국가', r => `${r.region_code} / ${r.country_code}`],
  ['GPU 수 / 시스템', r => `${val(r.gpu_count)} GPU / ${val(r.system_type)}`],
  ['GPU당 VRAM', r => r.vram_gb_per_gpu == null ? '미확인' : Number(r.vram_gb_per_gpu).toLocaleString() + ' GB'],
  ['vCPU / RAM', r => `${val(r.vcpu_count)} / ${r.ram_gb == null ? '미확인' : Number(r.ram_gb).toLocaleString() + ' GB'}`],
  ['내부 연결', r => r.intra_node_interconnect || '미확인'], ['계약 상품', r => r.contract_product_type],
  ['약정 / 선납', r => `${r.commitment_months ? r.commitment_months + '개월' : '기간 약정 없음'} / ${val(r.payment_option)}`],
  ['수집 시각', r => kstTime(r.collected_at)],
];
const specRows = computed(() => fields.map(([label, get]) => {
  const cells = picked.value.map(r => r ? String(get(r)) : null);
  return { label, cells, diff: cells.every(v => v != null) && cells[0] !== cells[1] };
}));
const diffCount = computed(() => specRows.value.filter(row => row.diff).length);

function selectModel(model, button) { P.model = model; P.picks = ['', '']; button?.focus({ preventScroll: true }); }
function setTerm(term) { P.term = term; P.picks = ['', '']; }
function setSide(key, i, value) {
  if (key === 'providers' && !groupProviders.value.includes(value)) return;
  P[key][i] = value;
  if (key === 'providers') P.regions[i] = 'ALL';
  if (key !== 'picks') P.picks[i] = '';
}
function csv() {
  downloadCSV('GPU_provider_comparison.csv', ['모델', '사업자', '상품', '리전', '계약', '약정개월', 'GPU수', 'USD_GPU시간', '수집UTC', '관측ID', '출처'],
    picked.value.filter(Boolean).map(r => [r.model_name, r.provider_name, r.original_product_name, r.region_code, r.contract_product_type, r.commitment_months, r.gpu_count, r.display_price, r.collected_at, r.observation_id, r.source_url]));
}
const termOptions = Object.entries(termLabels);
const providerOptions = computed(() => groupProviders.value.map(p => [p, p]));
</script>

<template>
  <section id="v-dashboard" class="view">
    <div v-if="error" class="mv cp-page rw-page">
      <header class="cp-hero"><span class="banner-label">사업자별 요금 비교</span><h1>자료 <em>조회 실패</em></h1><p>연결 상태를 확인한 뒤 다시 시도해 주세요.</p></header>
      <div class="rw-empty"><p>{{ error }}</p><button id="rwRetry" class="mv-btn" type="button" @click="load">다시 조회</button></div>
    </div>
    <div v-else-if="!snapshot" class="mv cp-page rw-page">
      <header class="cp-hero"><span class="banner-label">사업자별 요금 비교</span><h1>클라우드 <em>사업자 비교</em></h1><p>사업자별 상품 구성과 이용 요금을 비교합니다.</p></header>
      <div class="rw-loading" role="status">저장된 자료를 불러오고 있습니다.</div>
    </div>
    <div v-else class="mv cp-page rw-page rw-pair-page">
      <header class="cp-hero"><span class="banner-label">사업자별 요금 비교</span><h1>클라우드 <em>사업자 비교</em></h1><p>사업자별 상품 구성과 시간당 이용 요금을 비교합니다.</p></header>
      <section v-section-enter class="cp-overview rw-kpis" aria-label="선택한 사업자 비교 요약">
        <div><span>비교 중인 사업자</span><strong>{{ P.providers.join(' · ') }}</strong><p>{{ providerGroups[P.group].label }}</p></div>
        <div><span>선택한 GPU</span><strong>{{ P.model }}</strong><p>{{ termLabels[P.term] }}</p></div>
        <div><span>사업자별 최저 단가</span>
          <p v-for="(row, i) in cheapest" :key="i" class="rw-kpi-price"><b>{{ row ? money(prices[i]) : '미확보' }}</b> {{ P.providers[i] }} · {{ row?.region_code || (P.regions[i] === 'ALL' ? '전체 리전' : P.regions[i]) }}</p>
          <p>USD / GPU·시간</p>
        </div>
        <div><span>최저 단가 차이</span><strong>{{ comparable ? money(difference) : '—' }}</strong><p>{{ differenceNote }}</p></div>
      </section>
      <ModelTabs :models="snapshot.market.models" :selected="P.model" attr="data-rw-pair-model" :rows="candidates" :term="P.term" @select="selectModel" />
      <div class="rw-filter-actions">
        <div class="cp-modes" role="group" aria-label="비교 시장"><a class="mv-btn" :class="{ primary: P.group === 'general' }" href="#/dashboard/general">하이퍼스케일러</a><a class="mv-btn" :class="{ primary: P.group === 'specialist' }" href="#/dashboard/specialist">네오클라우드</a></div>
        <label>계약 유형<RegionPicker id="rwPairTerm" label="계약 유형" kind="plain" pair :options="termOptions" :model-value="P.term" @update:model-value="setTerm" /></label>
      </div>
      <div class="rw-pair-grid">
        <section v-for="i in [0, 1]" :key="i" v-section-enter class="rw-pair-card" :data-side="i">
          <div class="cp-results-head"><h2><i class="rw-pair-key" aria-hidden="true"></i>{{ P.providers[i] || '사업자' }}</h2><span class="rw-muted">{{ pools[i].length }}개 오퍼</span></div>
          <div class="rw-pair-selects">
            <label>사업자<RegionPicker :id="`rwPairProvider${i}`" :label="`${i ? '오른쪽' : '왼쪽'} 사업자`" kind="plain" pair :options="providerOptions" :model-value="P.providers[i]" @update:model-value="setSide('providers', i, $event)" /></label>
            <label>리전<RegionPicker :id="`rwPairRegion${i}`" :label="`${i ? '오른쪽' : '왼쪽'} 리전`" kind="pair-region" pair :options="regionOptions(pools[i])" :model-value="P.regions[i]" @update:model-value="setSide('regions', i, $event)" /></label>
          </div>
          <label>비교 상품<RegionPicker :id="`rwPairOffer${i}`" :label="`${i ? '오른쪽' : '왼쪽'} 비교 상품`" kind="plain" pair :options="offerOptions(choices[i])" :model-value="picked[i] ? pickKey(picked[i]) : ''" @update:model-value="setSide('picks', i, $event)" /></label>
          <div class="rw-pair-price">
            <template v-if="picked[i]">
              <strong><FxPrice :usd="picked[i].display_price" /></strong><span>USD / GPU·시간</span>
              <em v-if="gap(i)" class="rw-pair-gap" :data-dir="gap(i).dir">{{ gap(i).text }}</em>
              <p>{{ picked[i].original_product_name }} · {{ val(picked[i].gpu_count) }} GPU</p>
            </template>
            <div v-else class="rw-empty"><strong>선택 조건의 가격 미확보</strong><p>미확보는 0원이나 미판매를 뜻하지 않습니다. 다른 조건을 선택해 주세요.</p></div>
          </div>
          <button v-if="picked[i]" class="mv-btn" type="button" :data-market-offer="picked[i].offer_id" @click="openOffer(picked[i].offer_id, $event.currentTarget)">상세·근거</button>
        </section>
      </div>
      <div class="cp-context"><p><b>참고 자료</b>GPU 수·리전·CPU·RAM·연결망과 계약 조건이 다를 수 있습니다. 두 상품의 단가 차이를 동일 조건 할인율로 해석하지 마세요.</p></div>
      <div class="cp-results-head"><h2>상품 구성 나란히 보기</h2><button id="rwPairCSV" class="mv-btn" type="button" @click="csv">선택 자료 CSV</button></div>
      <div class="rw-spec-toolbar"><label class="rw-diff-toggle"><input id="rwPairDiffOnly" v-model="P.diffOnly" type="checkbox"> 다른 항목만 보기 <span>{{ diffCount }}개</span></label></div>
      <div class="mv-tablebox" tabindex="0" role="region" aria-label="두 상품의 구성 비교">
        <table class="mv-table rw-spec-table" :class="{ 'rw-diff-only': P.diffOnly }">
          <thead><tr><th>비교 항목</th><th>{{ P.providers[0] }}</th><th>{{ P.providers[1] }}</th></tr></thead>
          <tbody>
            <tr v-for="row in specRows" :key="row.label" :data-diff="row.diff ? '' : null">
              <th scope="row">{{ row.label }}<span v-if="row.diff" class="rw-diff">다름</span></th>
              <td v-for="(value, i) in row.cells" :key="i">{{ value != null ? value : '자료 미확보' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
