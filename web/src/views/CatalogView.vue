<script setup>
import { vSectionEnter } from '../directives/workspaceMotion.js';
import { openOffer } from '../stores/evidence.js';
// GPU 탐색·가격 비교 (#/catalog). 기존 gpu-explorer.js + research-workspace.js catalog()/modelDetail().
//  #/catalog                      모델·사업자 목록
//  #/catalog/models/<모델>?…      목록을 그 모델로 좁힌 바로가기 (side/region/offer 로 두 사업자 지정 가능)
//  #/catalog/providers/<id>       사업자 탭을 그 사업자로 좁힌 바로가기
//  #/catalog/provider/<id>        사업자 상품 목록
//  #/catalog/gpu/<모델>?provider&term  모델 상세 (가격 추이 + 상품 조건 비교)
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import FxPrice from '../components/FxPrice.vue';
import CatalogTrendCard from '../components/catalog/CatalogTrendCard.vue';
import CollectionCard from '../components/catalog/CollectionCard.vue';
import GpuComparison from '../components/catalog/GpuComparison.vue';
import { downloadCSV, isNumeric as valid, kstTime, money, priceOrder, termLabels, valueOrUnknown as val } from '../lib/format.js';
import { marketSnapshot } from '../lib/market-data.js';
import { chipModels, distinctCount as count, providerGroupLabel, providerRank, selectOptions as options } from '../lib/providers.js';
import { catalogState } from '../stores/catalog.js';

const route = useRoute();
const snapshot = shallowRef(null), error = ref('');
const pairFilter = 'selected-pair';

async function load() {
  error.value = '';
  try { snapshot.value = await marketSnapshot(); } catch (e) { error.value = e.message; }
}
load();

const meta = computed(() => snapshot.value?.market);
const candidates = computed(() => snapshot.value?.comparison.candidates || []);
const parts = computed(() => route.params.rest || []);
const id = computed(() => parts.value.slice(1).join('/'));
const detailModel = computed(() => parts.value[0] === 'gpu' && meta.value?.models.includes(id.value) ? id.value : null);
const detailProvider = computed(() => parts.value[0] === 'provider' ? Object.entries(meta.value?.providers || {}).find(([key]) => key === id.value)?.[1] || null : null);
const shortcutModel = computed(() => parts.value[0] === 'models' && meta.value?.models.includes(id.value) ? id.value : null);
const scopeKey = computed(() => parts.value.join('/') || 'index');
const knownProviders = computed(() => Object.values(meta.value?.providers || {}));
const sides = computed(() => {
  if (!shortcutModel.value) return [];
  const regions = [].concat(route.query.region || []), offers = [].concat(route.query.offer || []);
  return [].concat(route.query.side || []).slice(0, 2).map((provider, i) => ({ provider, region: regions[i] || 'ALL', offer: offers[i] || '' }))
    .filter(side => knownProviders.value.includes(side.provider));
});

// 화면(주소)마다 필터를 따로 기억한다. 처음 여는 주소는 목록 필터를 바탕으로 만든다.
function scopeFor(key) {
  if (key === 'index') return catalogState.index;
  if (!catalogState.scopes[key]) {
    const index = catalogState.index;
    catalogState.scopes[key] = { ...index, q: '', provider: detailProvider.value ? 'ALL' : index.provider, country: 'ALL', region: 'ALL', page: 0 };
  }
  return catalogState.scopes[key];
}
const C = computed(() => meta.value ? scopeFor(scopeKey.value) : catalogState.index);

// 바로가기 주소는 들어올 때마다 그 조건을 적용한다.
watch([() => route.fullPath, meta], () => {
  if (!meta.value || route.name !== 'catalog') return;
  const scope = scopeFor(scopeKey.value);
  if (shortcutModel.value) {
    const term = route.query.term, provider = route.query.provider;
    Object.assign(scope, { tab: 'models', q: shortcutModel.value, term: Object.hasOwn(termLabels, term) ? term : 'on_demand', provider: sides.value.length ? pairFilter : knownProviders.value.includes(provider) ? provider : 'ALL', page: 0 });
  }
  const providerShortcut = parts.value[0] === 'providers' && meta.value.providers[id.value];
  if (typeof providerShortcut === 'string') Object.assign(scope, { tab: 'providers', q: providerShortcut, provider: providerShortcut, term: 'on_demand', page: 0 });
  if (detailModel.value) applyModelLink();
}, { immediate: true });

const providerChoices = computed(() => {
  const list = options(candidates.value, 'provider_name');
  if (sides.value.length) list.splice(1, 0, [pairFilter, sides.value.map(s => s.provider + (s.region === 'ALL' ? '' : ' · ' + s.region)).join(' / ')]);
  return list;
});
function matchesProvider(row) {
  const c = C.value;
  if (c.provider !== pairFilter) return c.provider === 'ALL' || row.provider_name === c.provider;
  return sides.value.some(s => row.provider_name === s.provider && (s.region === 'ALL' || row.region_code === s.region) && (!s.offer || String(row.offer_id) === s.offer));
}
const pool = computed(() => candidates.value.filter(r => r.contract_type === C.value.term
  && (!detailProvider.value || r.provider_name === detailProvider.value) && matchesProvider(r)
  && (C.value.country === 'ALL' || r.country_code === C.value.country) && (C.value.region === 'ALL' || r.region_code === C.value.region)));
const query = computed(() => C.value.q.trim().toLowerCase());
const rows = computed(() => pool.value.filter(r => !query.value || `${r.model_name} ${r.provider_name} ${r.original_product_name} ${r.region_code}`.toLowerCase().includes(query.value))
  .sort((a, b) => C.value.sort === 'price' ? priceOrder(a.display_price, b.display_price, false) : a.model_name.localeCompare(b.model_name) || a.provider_name.localeCompare(b.provider_name)));
const modelRows = computed(() => {
  const list = chipModels(meta.value?.models || []).map(model => {
    const r = pool.value.filter(x => x.model_name === model), prices = r.map(x => x.display_price).filter(valid).map(Number);
    const gens = [...new Set(r.map(x => x.generation).filter(Boolean))];
    const vram = [...new Set(r.map(x => x.vram_gb_per_gpu).filter(valid).map(Number))].sort((a, b) => a - b);
    return { model, rows: r, prices, lowest: prices.length ? Math.min(...prices) : null, highest: prices.length ? Math.max(...prices) : null, gens, vram, providers: [...new Set(r.map(x => x.provider_name))], offers: count(r, 'offer_id') };
  }).filter(m => !(shortcutModel.value && query.value === shortcutModel.value.toLowerCase() && m.model !== shortcutModel.value))
    .filter(m => !query.value || ('NVIDIA 엔비디아 ' + m.model + ' ' + m.rows.map(r => r.generation).join(' ')).toLowerCase().includes(query.value));
  if (C.value.sort === 'price') list.sort((a, b) => priceOrder(a.lowest, b.lowest, false));
  return list;
});
const providerRows = computed(() => {
  const list = Object.entries(meta.value?.providers || {}).map(([pid, name]) => ({ id: pid, name, rows: pool.value.filter(r => r.provider_name === name) }))
    .filter(p => !query.value || (p.name + ' ' + p.rows.map(r => r.model_name).join(' ')).toLowerCase().includes(query.value));
  list.sort((a, b) => providerRank(a.name) - providerRank(b.name));
  if (C.value.sort === 'price') {
    const low = p => { const v = p.rows.map(r => r.display_price).filter(valid).map(Number); return v.length ? Math.min(...v) : null; };
    list.sort((a, b) => priceOrder(low(a), low(b), false));
  }
  return list;
});
const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / 20)));
const page = computed(() => Math.min(C.value.page, pages.value - 1));
const overview = computed(() => ({
  models: meta.value?.models.length || 0,
  pricedModels: count(candidates.value, 'model_name'),
  providers: count(candidates.value, 'provider_id'),
  providerNames: [...new Set(candidates.value.map(r => r.provider_name))].sort((a, b) => providerRank(a) - providerRank(b)).join(' · ') || '자료 없음',
  offers: count(candidates.value, 'offer_id').toLocaleString(),
}));
const providerCountryOptions = computed(() => options(candidates.value.filter(r => r.provider_name === detailProvider.value), 'country_code'));
const providerRegionOptions = computed(() => options(candidates.value.filter(r => r.provider_name === detailProvider.value && (C.value.country === 'ALL' || r.country_code === C.value.country)), 'region_code'));

function set(key, value) {
  C.value[key] = value;
  if (key === 'country') C.value.region = 'ALL';
  C.value.page = 0;
}
function setTab(tab) { C.value.tab = tab; C.value.q = ''; }
function exportOffers() {
  downloadCSV('GPU_catalog.csv', ['모델', '사업자', '상품', '리전', '계약', '약정개월', 'GPU수', 'USD_GPU시간', '수집UTC', '관측ID', '출처'],
    rows.value.map(r => [r.model_name, r.provider_name, r.original_product_name, r.region_code, r.contract_product_type, r.commitment_months, r.gpu_count, r.display_price, r.collected_at, r.observation_id, r.source_url]));
}
const offerLink = r => `#/catalog/gpu/${encodeURIComponent(r.model_name)}?${new URLSearchParams({ provider: r.provider_name, term: r.contract_type })}`;

// 모델 상세: 상품 조건 필터와 그래프 범위
const selection = computed(() => {
  const model = detailModel.value;
  if (!model) return null;
  const c = C.value;
  catalogState.priceScopes[model] ||= { model, mode: 'reference', type: 'ALL', provider: c.provider, country: c.country, region: c.region, query: '', term: c.term, months: 'ALL', generation: 'ALL', confidential: true, page: 0, group: '', sort: 'price' };
  return catalogState.priceScopes[model];
});
function applyModelLink() {
  const s = selection.value, queryText = route.fullPath.split('?')[1] || '';
  if (!s || !queryText || s.linkQuery === queryText) return;
  const provider = route.query.provider, term = route.query.term;
  if (provider === 'ALL' || knownProviders.value.includes(provider)) s.provider = provider;
  if (Object.hasOwn(termLabels, term)) s.term = term;
  Object.assign(s, { country: 'ALL', region: 'ALL', page: 0, linkQuery: queryText });
}
const trendScope = ref(null);
function onComparisonChange(current) {
  Object.assign(C.value, { term: current.term, provider: current.provider, country: current.country, region: current.region });
  trendScope.value = { provider: current.provider, country: current.country, region: current.region };
}
</script>

<template>
  <section v-if="!detailModel" id="gpuExplorer" aria-label="GPU 모델·사업자 탐색">
    <header class="gx-hero"><span class="banner-label">GPU 상품 탐색</span><h1>GPU 모델<span>·</span>사업자 탐색</h1><p>GPU 모델이나 사업자를 선택하면 상품 구성과 국가별 가격을 함께 확인할 수 있습니다.</p></header>
  </section>
  <section id="v-catalog" class="view">
    <div v-if="error" class="mv cp-page rw-page">
      <header v-section-enter class="cp-hero"><span class="banner-label">GPU 상품 탐색</span><h1>자료 <em>조회 실패</em></h1><p>연결 상태를 확인한 뒤 다시 시도해 주세요.</p></header>
      <div class="rw-empty"><p>{{ error }}</p><button id="rwRetry" class="mv-btn" type="button" @click="load">다시 조회</button></div>
    </div>
    <div v-else-if="!meta" class="mv cp-page rw-page">
      <header v-section-enter class="cp-hero"><span class="banner-label">GPU 상품 탐색</span><h1>GPU <em>카탈로그</em></h1><p>GPU 모델별 사양과 수집 가격을 제공합니다.</p></header>
      <div class="rw-loading" role="status">저장된 자료를 불러오고 있습니다.</div>
    </div>

    <!-- 모델 상세 -->
    <div v-else-if="detailModel" :key="detailModel" class="mv cp-page rw-page gx-model-detail">
      <div class="rw-catalog-top">
        <header v-section-enter class="cp-hero"><p class="cp-eyebrow">GPU 모델 · 상품과 공개 요금</p><h1>{{ detailModel }} <em>상품·가격 비교</em></h1><p>국가와 사업자, 계약 유형을 선택해 상품 구성과 가격을 확인하세요.</p><div class="gx-model-meta"><span>NVIDIA GPU</span><span>USD / GPU·시간</span></div></header>
        <div id="gxTrendHost"><CatalogTrendCard v-if="trendScope" :key="`${trendScope.provider}|${trendScope.country}|${trendScope.region}`" :model="detailModel" v-bind="trendScope" :candidates="candidates" /></div>
      </div>
      <div id="gxPriceHost" role="region" :aria-label="`${detailModel} 상품 조건과 가격`"><GpuComparison :selection="selection" @change="onComparisonChange" /></div>
    </div>

    <!-- 목록 · 사업자 상품 목록 -->
    <div v-else class="mv cp-page rw-page">
      <header v-section-enter class="cp-hero"><span class="banner-label">GPU 상품 탐색</span>
        <h1 v-if="detailProvider">{{ detailProvider }} <em>상품 카탈로그</em></h1><h1 v-else>GPU <em>카탈로그</em></h1>
        <p>{{ detailProvider ? '상품별 GPU 구성, 리전, 계약 조건과 수집 가격을 제공합니다.' : 'GPU 모델별 사양과 공개 요금, 이용 조건을 제공합니다.' }}</p>
      </header>
      <section v-section-enter class="cp-overview" aria-label="전체 수집 현황">
        <div><span>조사 대상 GPU</span><strong>{{ overview.models }}<small>개 모델</small></strong><p>{{ overview.pricedModels }}개 모델 가격 확보</p></div>
        <div><span>가격 확보 사업자</span><strong>{{ overview.providers }}<small>개 사업자</small></strong><p>{{ overview.providerNames }}</p></div>
        <div><span>수집된 가격 오퍼</span><strong>{{ overview.offers }}<small>개</small></strong><p>온디맨드 · 스팟 · 장기약정</p></div>
        <CollectionCard :rows="candidates" />
      </section>
      <a v-if="detailProvider" class="rw-back" href="#/catalog">전체 GPU 카탈로그</a>
      <div v-else class="cp-explorer-head"><h2>모델과 사업자</h2>
        <div class="cp-modes" role="group" aria-label="카탈로그 종류">
          <button class="mv-btn" :class="{ primary: C.tab === 'models' }" type="button" data-rw-cat="models" :aria-pressed="String(C.tab === 'models')" @click="setTab('models')">GPU 모델</button>
          <button class="mv-btn" :class="{ primary: C.tab === 'providers' }" type="button" data-rw-cat="providers" :aria-pressed="String(C.tab === 'providers')" @click="setTab('providers')">사업자</button>
        </div>
      </div>
      <div class="cp-filterbar rw-catalog-filters">
        <label class="cp-search"><span>검색</span><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input id="rwCatSearch" type="search" :placeholder="detailProvider ? '상품, GPU, 리전 검색' : 'GPU 모델 또는 사업자 검색'" :value="C.q" @input="set('q', $event.target.value)"></div></label>
        <label>계약 유형<select id="rwCatTerm" :value="C.term" @change="set('term', $event.target.value)"><option v-for="(label, key) in termLabels" :key="key" :value="key">{{ label }}</option></select></label>
        <label>사업자<select id="rwCatProvider" :value="C.provider" @change="set('provider', $event.target.value)"><option v-for="[key, label] in providerChoices" :key="key" :value="key">{{ label }}</option></select></label>
        <template v-if="detailProvider">
          <label>국가<select id="rwCatCountry" :value="C.country" @change="set('country', $event.target.value)"><option v-for="[key, label] in providerCountryOptions" :key="key" :value="key">{{ label }}</option></select></label>
          <label>리전<select id="rwCatRegion" :value="C.region" @change="set('region', $event.target.value)"><option v-for="[key, label] in providerRegionOptions" :key="key" :value="key">{{ label }}</option></select></label>
        </template>
        <label>정렬<select id="rwCatSort" :value="C.sort" @change="set('sort', $event.target.value)"><option value="name">기본 순서</option><option value="price">낮은 수집 단가순</option></select></label>
      </div>
      <div class="cp-context"><p><b>참고 자료</b>선택한 계약 유형의 수집 단가 범위입니다. 상품 구성·지역·약정 조건이 다르므로 동일 조건 시장 대표가격을 뜻하지 않습니다.</p></div>

      <template v-if="detailProvider">
        <div class="cp-results-head"><h2>수집 상품 <small>{{ rows.length }}</small></h2><button id="rwCatCSV" class="mv-btn" type="button" @click="exportOffers">CSV 다운로드</button></div>
        <div class="mv-tablebox" tabindex="0" role="region" aria-label="상품 가격 목록: 가로로 스크롤">
          <table class="mv-table rw-offers">
            <thead><tr><th v-for="title in ['GPU / 상품', '사업자', '국가 / 리전', '계약 조건', '시간당 가격', '가격 근거']" :key="title" scope="col">{{ title }}</th></tr></thead>
            <tbody>
              <tr v-for="r in rows.slice(page * 20, (page + 1) * 20)" :key="r.offer_id">
                <td><div class="cp-product"><img src="/static/icons/nvidia.svg" alt="NVIDIA"><div><a class="rw-model-link" :href="offerLink(r)"><b>{{ r.model_name }}</b></a><span>{{ r.original_product_name }}</span></div></div><div class="cp-spec">{{ val(r.gpu_count) }} GPU · {{ val(r.system_type) }}</div></td>
                <td><b>{{ r.provider_name }}</b></td>
                <td><b>{{ val(r.country_code) }}</b><span>{{ val(r.region_code) }}</span></td>
                <td><b>{{ termLabels[r.contract_type] || val(r.contract_type) }}</b><span>{{ r.contract_product_type }}</span><span>{{ r.commitment_months ? r.commitment_months + '개월' : '기간 약정 없음' }} · {{ val(r.payment_option) }}</span></td>
                <td class="cp-price"><strong><FxPrice :usd="r.display_price" /></strong><span>USD / GPU·시간</span></td>
                <td class="cp-evidence"><span class="cp-status">수집 자료</span><span>{{ kstTime(r.collected_at) }}</span><button class="mv-btn" type="button" :data-market-offer="r.offer_id" @click="openOffer(r.offer_id, $event.currentTarget)">상세·근거</button></td>
              </tr>
              <tr v-if="!rows.length"><td colspan="6"><div class="rw-empty"><strong>선택 조건의 가격 자료가 없습니다.</strong><p>미확보는 0원이나 미판매를 뜻하지 않습니다. 다른 조건을 선택해 주세요.</p></div></td></tr>
            </tbody>
          </table>
        </div>
        <div class="cp-pager"><button id="rwCatPrev" class="mv-btn" type="button" :disabled="page === 0" @click="C.page = page - 1">이전</button><span>{{ page + 1 }} / {{ pages }}</span><button id="rwCatNext" class="mv-btn" type="button" :disabled="page + 1 >= pages" @click="C.page = page + 1">다음</button></div>
      </template>

      <div v-else-if="C.tab === 'models'" class="mv-tablebox" tabindex="0" role="region" aria-label="GPU 모델 카탈로그 표">
        <table class="mv-table rw-model-table">
          <thead><tr><th v-for="title in ['GPU 모델', '세대 / 상품 메모리', '수집 단가 범위 · 참고', '가격 확보 사업자', '수집 오퍼', '상세 보기']" :key="title" scope="col">{{ title }}</th></tr></thead>
          <tbody>
            <tr v-for="m in modelRows" :key="m.model" :class="{ 'rw-model-empty': !m.prices.length }">
              <td><a class="cp-product rw-model-link" :href="`#/catalog/gpu/${encodeURIComponent(m.model)}`"><img src="/static/icons/nvidia.svg" alt="NVIDIA"><div><b>{{ m.model }}</b><span>NVIDIA GPU</span></div></a></td>
              <td><b>{{ m.gens.join(' · ') || '사양 미확보' }}</b><span v-if="m.vram.length">{{ m.vram.map(x => x.toLocaleString()).join(' / ') }} GB/GPU · <span class="rw-nowrap">수집 상품 기준</span></span></td>
              <td class="cp-price rw-model-price">
                <template v-if="m.prices.length"><strong>{{ money(m.lowest) }}<template v-if="m.highest !== m.lowest"><span class="rw-range-sep" aria-label="부터">–</span>{{ money(m.highest) }}</template></strong><span>USD / GPU·시간</span></template>
                <span v-else class="rw-missing">가격 미확보</span>
              </td>
              <td><span v-if="m.providers.length" class="rw-provider-list"><span v-for="name in m.providers" :key="name">{{ name }}</span></span><span v-else class="rw-missing">미확보</span></td>
              <td><b v-if="m.offers">{{ m.offers }}개</b><span v-else class="rw-missing">0개</span></td>
              <td><a class="mv-btn" :href="`#/catalog/gpu/${encodeURIComponent(m.model)}`">상품·가격 보기</a></td>
            </tr>
            <tr v-if="!modelRows.length"><td colspan="6"><div class="rw-empty"><strong>검색 조건에 맞는 모델이 없습니다.</strong><p>미확보는 0원이나 미판매를 뜻하지 않습니다. 다른 조건을 선택해 주세요.</p></div></td></tr>
          </tbody>
        </table>
      </div>

      <div v-else class="mv-tablebox" tabindex="0" role="region" aria-label="사업자 카탈로그 표">
        <table class="mv-table rw-provider-table">
          <thead><tr><th>사업자</th><th>가격 확보 GPU</th><th>수집 오퍼</th><th>수집 국가</th><th>상품 보기</th></tr></thead>
          <tbody>
            <tr v-for="p in providerRows" :key="p.id">
              <td><b class="rw-provider-name">{{ p.name }}</b><span>{{ providerGroupLabel(p.name) }}</span></td>
              <td><b>{{ [...new Set(p.rows.map(r => r.model_name))].join(' · ') || '미확보' }}</b></td>
              <td><b>{{ count(p.rows, 'offer_id') }}개</b></td>
              <td>{{ count(p.rows, 'country_code') }}개 국가</td>
              <td><a class="mv-btn" :href="`#/catalog/provider/${encodeURIComponent(p.id)}`">상품 보기</a></td>
            </tr>
            <tr v-if="!providerRows.length"><td colspan="5"><div class="rw-empty"><strong>일치하는 사업자가 없습니다.</strong><p>미확보는 0원이나 미판매를 뜻하지 않습니다. 다른 조건을 선택해 주세요.</p></div></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
