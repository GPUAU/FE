<script setup>
import { vSectionEnter } from '../../directives/workspaceMotion.js';
import { openOffer } from '../../stores/evidence.js';
// 모델 상세의 '상품 조건' 필터와 전체 상품 표 (기존 comparison-v02.js renderGpuComparison, 모델 상세에 넣는 형태)
import { computed, ref, watch } from 'vue';
import FxPrice from '../FxPrice.vue';
import RegionPicker from '../RegionPicker.vue';
import { countryLabel, downloadCSV, kstTime, priceOrder, termLabels, valueOrUnknown as val } from '../../lib/format.js';
import { marketCatalog, modelRows } from '../../lib/market-data.js';
import { regionCell, regionName } from '../../lib/region-display.js';

const props = defineProps({ selection: { type: Object, required: true } });
const emit = defineEmits(['change']);
const S = props.selection;
const catalog = ref(null), candidates = ref([]), error = ref(''), busy = ref(true);

async function load() {
  busy.value = true;
  error.value = '';
  try {
    const cat = await marketCatalog();
    const model = cat.models.find(item => item.name === S.model);
    candidates.value = model ? await modelRows(model) : [];
    catalog.value = cat;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
load();

const options = values => [['ALL', '전체'], ...[...new Set(values.filter(Boolean))].sort().map(value => [value, value])];
const modelCandidates = computed(() => candidates.value.filter(r => r.model_name === S.model));
const countryOptions = computed(() => options(modelCandidates.value.map(r => r.country_code)).map(([code, label]) => [code, code === 'ALL' ? label : countryLabel(code)]));
const regionOptions = computed(() => options(modelCandidates.value.filter(r => S.country === 'ALL' || r.country_code === S.country).map(r => r.region_code)));
const providerOptions = computed(() => [['ALL', '모든 사업자'], ...(catalog.value?.providers || []).map(({ name }) => [name, name])]);

const rows = computed(() => {
  const query = S.query.trim().toLowerCase();
  return candidates.value.filter(r => r.model_name === S.model
    && (S.region === 'ALL' || r.region_code === S.region)
    && (S.term === 'ALL' || r.contract_type === S.term)
    && (S.months === 'ALL' || String(r.commitment_months ?? (r.contract_type === 'commitment' ? 'UNKNOWN' : 0)) === S.months)
    && (S.provider === 'ALL' || r.provider_name === S.provider)
    && (S.country === 'ALL' || r.country_code === S.country)
    && (S.generation === 'ALL' || (S.generation === 'UNKNOWN' ? !r.generation : r.generation === S.generation))
    && (S.type === 'ALL' || r.provider_type === S.type)
    && (S.confidential || r.service_option !== 'confidential'))
    .filter(r => !query || `${r.provider_name} ${r.original_product_name} ${r.region_code} ${regionName(r.region_code)} ${r.contract_product_type}`.toLowerCase().includes(query));
});
const shown = computed(() => [...rows.value].sort((a, b) => S.sort === 'latest' ? Date.parse(b.collected_at) - Date.parse(a.collected_at)
  : S.sort === 'provider' ? String(a.provider_name).localeCompare(String(b.provider_name))
    : priceOrder(a.display_price, b.display_price, S.sort === 'price_desc')));
const pages = computed(() => Math.max(1, Math.ceil(shown.value.length / 20)));
const page = computed(() => Math.min(S.page, pages.value - 1));
const pageRows = computed(() => shown.value.slice(page.value * 20, (page.value + 1) * 20));
const excluded = computed(() => rows.value.filter(row => row.comparison_reasons.strict.length));
const reasons = computed(() => {
  const counts = new Map();
  excluded.value.forEach(row => row.comparison_reasons.strict.forEach(reason => counts.set(reason, (counts.get(reason) || 0) + 1)));
  return [...counts];
});
const counts = computed(() => [['상품', 'product_id'], ['오퍼', 'offer_id'], ['사업자', 'provider_id'], ['관측', 'observation_id']]
  .map(([label, key]) => [label, new Set(shown.value.map(r => r[key]).filter(value => value != null)).size]));

function set(key, value) {
  S[key] = value;
  if (key === 'country') S.region = 'ALL';
  S.page = 0;
}
function reset() {
  Object.assign(S, { mode: 'reference', term: 'on_demand', months: 'ALL', provider: 'ALL', country: 'ALL', region: 'ALL', query: '', type: 'ALL', generation: 'ALL', confidential: true, page: 0, group: '', sort: 'price' });
}
function csv() {
  downloadCSV('GPU_condition_comparison.csv', ['관측ID', '상품ID', '오퍼ID', '사업자', '모델', '국가', '리전', '계약', '약정개월', '선납', '실효USD_GPU시간', '수집UTC', '비교방식', '제외사유', '출처'],
    shown.value.map(r => [r.observation_id, r.product_id, r.offer_id, r.provider_name, r.model_name, r.country_code, r.region_code, r.contract_product_type, r.commitment_months, r.payment_option, r.display_price, r.collected_at, '참고 비교', r.comparison_reasons.strict.join('; '), r.source_url]));
}
const vram = value => Number(value).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const providerType = type => type === 'hyperscaler' ? '종합 클라우드' : type === 'neocloud' ? 'GPU 특화' : '유형 미확인';

watch(() => [S.term, S.provider, S.country, S.region, catalog.value], () => { if (catalog.value) emit('change', S, candidates.value); }, { immediate: true });
</script>

<template>
  <p v-if="busy && !catalog" role="status">상품 가격을 불러오는 중입니다.</p>
  <div v-else-if="error" class="rw-empty"><p>{{ error }}</p><button class="mv-btn" type="button" @click="load">다시 조회</button></div>
  <div v-else class="mv cp-page gx-detail-prices">
    <section v-section-enter class="cp-explorer" aria-labelledby="cpExplorerTitle">
      <div class="cp-explorer-head"><h2 id="cpExplorerTitle">상품 조건</h2><button id="cpReset" type="button" class="cp-reset" @click="reset">필터 초기화</button></div>
      <div class="cp-filterbar">
        <label class="cp-search"><span>상품 검색</span><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input id="cpSearch" type="search" :value="S.query" placeholder="사업자, 상품, 리전 검색" @input="set('query', $event.target.value)"></div></label>
        <label>계약 유형<select id="cpTerm" :value="S.term" @change="set('term', $event.target.value)"><option v-for="(label, key) in termLabels" :key="key" :value="key">{{ label }}</option></select></label>
        <label>사업자 유형<select id="cpType" :value="S.type" @change="set('type', $event.target.value)"><option value="ALL">전체</option><option value="hyperscaler">종합 클라우드</option><option value="neocloud">GPU 특화</option></select></label>
        <label>사업자<select id="cpProvider" :value="S.provider" @change="set('provider', $event.target.value)"><option v-for="[key, label] in providerOptions" :key="key" :value="key">{{ label }}</option></select></label>
        <label>국가<select id="cpCountry" :value="S.country" @change="set('country', $event.target.value)"><option v-for="[key, label] in countryOptions" :key="key" :value="key">{{ label }}</option></select></label>
        <label>서비스 지역<RegionPicker id="cpRegion" label="서비스 지역" :options="regionOptions" :model-value="S.region" @update:model-value="set('region', $event)" /></label>
        <label>정렬<select id="cpSort" :value="S.sort" @change="set('sort', $event.target.value)"><option value="price">낮은 가격순</option><option value="price_desc">높은 가격순</option><option value="latest">최근 수집순</option><option value="provider">사업자순</option></select></label>
      </div>
    </section>
    <section class="cp-context" aria-label="비교 기준">
      <p><b>가격 안내</b>구성·계약이 다르거나 미확인인 참고 가격입니다. 최저·중앙·최고 집계에서 제외합니다.</p>
      <details id="cpMethod"><summary>비교 기준·제외 사유</summary><div class="cp-method-body">
        <p>최신 비교에서 제외되는 사유가 있어도 원본 가격과 이력은 보존합니다.</p>
        <template v-if="reasons.length"><p><b>집계 제외 {{ excluded.length }}개 오퍼</b> · 한 오퍼에 여러 사유가 있을 수 있습니다.</p><ul><li v-for="[reason, count] in reasons" :key="reason">{{ reason }} <b>{{ count }}개</b></li></ul></template>
        <p v-else>현재 필터에 해당하는 집계 제외 사유가 없습니다.</p>
      </div></details>
    </section>
    <section class="cp-results" aria-labelledby="cpResultsTitle">
      <div class="cp-results-head">
        <div><h2 id="cpResultsTitle">{{ S.model }} <span>전체 상품</span><small>{{ shown.length }}</small></h2><p aria-live="polite"><template v-for="([label, count], i) in counts" :key="label">{{ i ? ' · ' : '' }}{{ label }} <b>{{ count }}</b></template> <span class="cp-unit">USD / GPU·시간</span></p></div>
        <button id="cpCSV" class="mv-btn" type="button" @click="csv">CSV 다운로드</button>
      </div>
      <div class="mv-tablebox" tabindex="0" role="region" aria-label="가격 비교 표: 가로로 스크롤하여 전체 열 확인">
        <table class="mv-table">
          <caption class="cp-sr">{{ S.model }} 참고 비교 가격과 상품 조건</caption>
          <thead><tr><th scope="col">GPU / 상품 구성</th><th scope="col">사업자</th><th scope="col">국가 / 서비스 지역</th><th scope="col">계약 조건</th><th scope="col">시간당 가격 <small>USD / GPU</small></th><th scope="col">가격 근거</th></tr></thead>
          <tbody>
            <tr v-for="r in pageRows" :key="r.offer_id">
              <td>
                <div class="cp-product"><img src="/static/icons/nvidia.svg" alt="NVIDIA"><div><b>{{ r.model_name }}</b><span>{{ r.original_product_name }}</span></div></div>
                <div class="cp-spec">{{ val(r.gpu_count) }} GPU · {{ val(r.system_type) }}{{ r.vram_gb_per_gpu ? ' · ' + vram(r.vram_gb_per_gpu) + ' GB/GPU' : '' }}</div>
                <details class="cp-spec-details"><summary>상세 구성</summary><p>서비스 {{ val(r.service_option) }} / 내부 연결 {{ val(r.intra_node_interconnect) }}<br>vCPU {{ val(r.vcpu_count) }} / RAM {{ val(r.ram_gb) }} GB<br>스토리지 {{ val(r.storage_description) }}<br>노드 간 네트워크 {{ val(r.inter_node_network) }}</p></details>
              </td>
              <td><b class="cp-provider">{{ r.provider_name }}</b><span>{{ providerType(r.provider_type) }}</span></td>
              <td><b>{{ regionCell(r.country_code, r.region_code).place }}</b><span>{{ regionCell(r.country_code, r.region_code).code }}</span></td>
              <td><b>{{ val(termLabels[r.contract_type] || r.contract_product_type) }}</b><span>{{ r.contract_type === 'on_demand' || r.contract_type === 'spot' ? '기간 약정 없음' : (r.commitment_months ?? '미확인') + '개월' }}</span><span>선납 {{ val(r.payment_option) }}</span></td>
              <td class="cp-price"><strong><FxPrice :usd="r.display_price" /></strong><span class="cp-price-meta">{{ r.price_certainty ?? '' }} · {{ r.result_status ?? '' }}</span></td>
              <td class="cp-evidence">
                <span class="cp-status">수집 자료</span><span>{{ kstTime(r.collected_at) }}</span>
                <button class="mv-btn" type="button" :data-market-offer="r.offer_id" @click="openOffer(r.offer_id, $event.currentTarget)">상세·근거</button>
                <details v-if="r.comparison_reasons.strict.length"><summary>집계 제외 사유</summary><ul><li v-for="reason in r.comparison_reasons.strict" :key="reason">{{ reason }}</li></ul></details>
                <span v-else>조건 확인됨</span>
              </td>
            </tr>
            <tr v-if="!pageRows.length"><td colspan="6"><div class="cp-empty"><strong>선택한 조건의 가격이 아직 없습니다.</strong><p>필터를 변경하거나 다른 GPU 모델을 선택해 보세요.<br>미수집·미확보는 0원 또는 미판매를 뜻하지 않습니다.</p><button id="cpShowReference" type="button" class="mv-btn" @click="reset">필터 초기화</button></div></td></tr>
          </tbody>
        </table>
      </div>
      <div class="cp-pager"><button id="cpPrevious" class="mv-btn" type="button" :disabled="page === 0" @click="S.page = page - 1">이전</button><span>{{ page + 1 }} / {{ pages }}</span><button id="cpNext" class="mv-btn" type="button" :disabled="page + 1 === pages" @click="S.page = page + 1">다음</button></div>
    </section>
  </div>
</template>
