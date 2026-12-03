<script setup>
// 홈 (기존 home-overview.js). 모든 수치는 저장된 관측값으로 계산한다.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { catalogModelListUrl, day as homeDayRaw, isNumeric, money } from '../lib/format.js';
import { marketSnapshot, resetMarketCache } from '../lib/market-data.js';
import { useReveal } from '../composables/useReveal.js';

const router = useRouter();
const state = ref('loading');
const snapshot = ref(null);
const root = ref(null), finder = ref(null), finderTitle = ref(null);
const form = ref({ model: '', provider: 'ALL', term: 'on_demand' });

const priority = ['B300', 'GB300', 'VR200'];
const priceCardOrder = ['VR200', 'B300', 'GB300', 'B200', 'GB200', 'H200', 'H100'];
const homeDate = value => Number.isFinite(Date.parse(value)) ? homeDayRaw(value) : '수집일 미확인';
const validPrice = row => isNumeric(row.display_price) && Number(row.display_price) >= 0;

async function load() {
  state.value = 'loading';
  try {
    snapshot.value = await marketSnapshot();
    state.value = 'ready';
    form.value.model = models.value[0] || '';
    await nextTick();
    reveal(root.value);
  } catch {
    state.value = 'error';
  }
}
function retry() { resetMarketCache(); load(); }

const rows = computed(() => snapshot.value?.comparison.candidates || []);
const valid = computed(() => rows.value.filter(validPrice));
const models = computed(() => {
  const list = [...(snapshot.value?.market.models || [])];
  const rank = model => priority.includes(model) ? priority.indexOf(model) : 3;
  return list.sort((a, b) => rank(a) - rank(b));
});
const priceCardModels = computed(() => priceCardOrder.filter(model => models.value.includes(model))
  .concat(models.value.filter(model => !priceCardOrder.includes(model))));
const providers = computed(() => Object.entries(snapshot.value?.market.providers || {}));
const pricedModels = computed(() => new Set(valid.value.map(row => row.model_name)));
const pricedProviders = computed(() => new Set(valid.value.map(row => row.provider_name)));
const pricedOffers = computed(() => new Set(valid.value.map(row => row.offer_id)).size);
const latest = computed(() => {
  const times = rows.value.map(row => Date.parse(row.collected_at)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
});

function card(model) {
  const available = valid.value.filter(row => row.model_name === model && row.contract_type === 'on_demand' && row.service_option !== 'confidential');
  const quote = [...available].sort((a, b) => Number(a.display_price) - Number(b.display_price))[0];
  return {
    model,
    focus: priority.includes(model),
    quote,
    meta: available.length ? new Set(available.map(row => row.provider_name)).size + '개 사업자 · ' + available.length + '개 온디맨드 오퍼' : '온디맨드 가격 미확보',
  };
}
const cards = computed(() => priceCardModels.value.map(card));
const providerCards = computed(() => providers.value.map(([id, name]) => {
  const pool = valid.value.filter(row => row.provider_name === name);
  return {
    id, name,
    mark: id === 'aws' ? 'aws' : name.slice(0, 1),
    summary: pool.length ? new Set(pool.map(row => row.model_name)).size + '개 모델 · ' + new Set(pool.map(row => row.offer_id)).size + '개 가격 오퍼' : '현재 확보된 가격 없음',
    state: pool.length ? '자료 확보' : '미확보',
  };
}));

function explore() {
  finderTitle.value?.focus({ preventScroll: true });
  finder.value?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
}
function compare() {
  const { model, provider, term } = form.value;
  router.push(catalogModelListUrl(model, new URLSearchParams({ provider, term })).slice(1));
}

const { reveal, cleanup } = useReveal();
onMounted(load);
onBeforeUnmount(cleanup);
const icons = {
  compare: '<path d="M4 4h6v16H4zM14 4h6v16h-6zM6 8h2M16 8h2M6 12h2M16 12h2"/>',
  contract: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7M3 3v5h5M12 7v5l3 2"/>',
};
</script>

<template>
  <section id="v-home" class="view">
    <div v-if="state === 'loading'" class="ho-loading" role="status">GPU 가격과 수집 현황을 불러오는 중입니다.</div>
    <div v-else-if="state === 'error'" class="ho-loading">
      <h1>가격 정보를 불러오지 못했습니다.</h1>
      <p>잠시 후 다시 시도해 주세요.</p>
      <button id="hoRetry" class="ho-button" type="button" @click="retry">다시 불러오기</button>
    </div>
    <div v-else ref="root" class="ho ho-corporate">
      <section class="hc-hero" aria-labelledby="hoTitle">
        <img class="hc-hero-image" src="/static/img/gpu-datacenter-hero.jpg" alt="" fetchpriority="high" width="1632" height="960">
        <div class="hc-hero-shade"></div>
        <div class="hc-hero-copy">
          <p class="hc-eyebrow">GPU 시세 인덱스</p>
          <h1 id="hoTitle">GPU 클라우드의<br><em>가격을 비교합니다.</em></h1>
          <p class="hc-hero-lead">모델별 공개 요금부터 계약 조건까지.<br>GPU 도입에 필요한 정보를 확인하세요.</p>
          <div class="hc-hero-actions"><a href="#/catalog" class="hc-primary">가격 비교</a><a href="#/catalog" class="hc-secondary">GPU 카탈로그</a></div>
        </div>
        <div class="hc-hero-foot"><button id="hcExplore" class="hc-scroll" type="button" @click="explore">가격 검색 <span class="hc-scroll-line" aria-hidden="true"></span></button></div>
      </section>
      <div class="hc-wrap">
        <section id="hoFinder" ref="finder" class="hc-finder" aria-labelledby="hoFinderTitle">
          <div class="hc-find-heading">
            <div><p class="hc-eyebrow">가격 검색</p><h2 id="hoFinderTitle" ref="finderTitle" tabindex="-1">어떤 GPU가 필요하신가요?</h2></div>
            <p>모델과 이용 조건을 선택하면<br>수집된 가격을 비교할 수 있습니다.</p>
          </div>
          <form id="hoCompareForm" class="ho-search" aria-label="GPU 가격 빠른 비교" @submit.prevent="compare">
            <label><span>GPU 모델</span><select v-model="form.model" name="model" aria-label="비교할 GPU 모델"><option v-for="model in models" :key="model" :value="model">{{ model }}</option></select></label>
            <label><span>사업자</span><select v-model="form.provider" name="provider" aria-label="비교할 사업자"><option value="ALL">모든 사업자</option><option v-for="[id, name] in providers" :key="id" :value="name">{{ name }}</option></select></label>
            <label><span>계약 유형</span><select v-model="form.term" name="term" aria-label="비교할 계약 유형"><option value="on_demand">온디맨드</option><option value="spot">스팟</option><option value="commitment">장기약정</option></select></label>
            <button class="ho-button" type="submit">가격 비교하기</button>
          </form>
          <div class="ho-shortcuts">
            <span>빠른 탐색</span>
            <a v-for="model in models.slice(0, 3)" :key="model" :href="catalogModelListUrl(model)">{{ model }}</a>
            <a href="#/dashboard/general/aws-oracle">AWS · Oracle 비교</a>
          </div>
          <div class="ho-statbar">
            <a href="#/catalog"><strong>{{ models.length }}</strong><span>조사 대상 GPU</span></a>
            <a href="#/catalog"><strong>{{ pricedModels.size }}</strong><span>가격 확보 모델</span></a>
            <a href="#/dashboard"><strong>{{ pricedProviders.size }}</strong><span>가격 확보 사업자</span></a>
            <a href="#/trend"><strong>{{ pricedOffers.toLocaleString() }}</strong><span>가격 확보 오퍼</span></a>
            <div class="ho-updated"><span>최근 수집일 · KST</span><b>{{ homeDate(latest) }}</b></div>
          </div>
        </section>

        <section class="hc-gateway" aria-labelledby="hcGatewayTitle">
          <div class="hc-gateway-heading"><p class="hc-eyebrow">GPU 서비스</p><h2 id="hcGatewayTitle">정보를 찾고, 조건을 비교하고,<br>사업성을 검토합니다.</h2></div>
          <div class="hc-gateway-grid">
            <a class="hc-gateway-card hc-catalog" href="#/catalog"><img src="/static/img/cloud-infrastructure-white.png" alt="" loading="lazy"><div><span>GPU 카탈로그</span><h3>모델별 사양과<br>공개 요금</h3><p>B300 · GB300 · VR200</p></div><span class="hc-gateway-cta">카탈로그 보기</span></a>
            <a class="hc-gateway-card hc-providers" href="#/dashboard/general/aws-oracle"><img src="/static/img/gpu-datacenter-hero.jpg" alt="" loading="lazy"><div><span>사업자 비교</span><h3>같은 GPU,<br>다른 이용 조건</h3><p>AWS · Oracle</p></div><span class="hc-gateway-cta">사업자별 요금 보기</span></a>
            <a class="hc-gateway-card hc-business-card" href="#/cost"><span class="hc-ribbon" aria-hidden="true"></span><div><span>사업성 검토</span><h3>청구서 분석<br>원가 검토</h3><p>가동률과 제안가에 따른 사업성 검토</p></div><span class="hc-gateway-cta">사업성 검토하기</span></a>
          </div>
        </section>

        <section class="ho-section" aria-labelledby="hoModels">
          <div class="ho-section-heading"><div><p class="hc-eyebrow">수집 가격</p><h2 id="hoModels">GPU 모델별 가격</h2></div><a class="ho-text-link" href="#/catalog">전체 GPU 카탈로그</a></div>
          <p class="ho-section-description">수집된 온디맨드 요금입니다. 상품 구성과 지역이 다른 참고 가격으로, 세부 조건은 가격 비교에서 확인할 수 있습니다.</p>
          <div class="ho-gpu-grid">
            <article v-for="item in cards" :key="item.model" class="ho-gpu-card">
              <div class="ho-card-top">
                <span class="ho-chip-icon"><img src="/static/icons/nvidia.svg" alt="NVIDIA 로고" width="28" height="28"></span>
                <span class="ho-tag" :class="{ muted: !item.quote }">{{ item.focus ? '중점 조사' : '참조 모델' }}</span>
              </div>
              <a class="ho-model-name" :href="catalogModelListUrl(item.model)"><span>NVIDIA</span><h3>{{ item.model }}</h3></a>
              <p class="ho-model-meta">{{ item.meta }}</p>
              <div class="ho-quote">
                <span>{{ item.quote ? '수집 최저 단가 · 참고' : '공개 가격 확인 상태' }}</span>
                <strong :class="{ 'ho-missing': !item.quote }">{{ item.quote ? money(item.quote.display_price) : '가격 미확보' }}</strong>
                <small>{{ item.quote ? 'USD / GPU·시간' : '0원 또는 미판매를 뜻하지 않습니다.' }}</small>
              </div>
              <div class="ho-quote-source">
                <template v-if="item.quote"><b>{{ item.quote.provider_name }}</b><span>{{ homeDate(item.quote.collected_at) }}</span></template>
                <span v-else>확인된 사양은 모델 상세에서 제공합니다.</span>
              </div>
              <a class="ho-card-action" :href="catalogModelListUrl(item.model)">{{ item.quote ? '상품·조건 비교' : '모델 상세' }}</a>
            </article>
          </div>
        </section>

        <section class="ho-section" aria-labelledby="hoTools">
          <div class="ho-section-heading"><div><p class="hc-eyebrow">가격 분석</p><h2 id="hoTools">조건과 변화까지 확인합니다.</h2></div></div>
          <div class="ho-tool-grid">
            <a href="#/dashboard/general/aws-oracle" class="ho-tool"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" v-html="icons.compare"></svg><h3>사업자별 가격 비교</h3><p>AWS와 Oracle의 상품 구성과<br>GPU당 요금을 비교합니다.</p><span>AWS · Oracle</span></a>
            <a href="#/discounts" class="ho-tool"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" v-html="icons.contract"></svg><h3>계약 할인·견적</h3><p>우리 판매단가와 할인율로<br>3년·5년 예상 견적을 계산합니다.</p><span>사용자 할인율 · 경쟁사 가격 참고</span></a>
            <a href="#/trend" class="ho-tool"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" v-html="icons.history"></svg><h3>가격 관측 이력</h3><p>수집 시점별 가격 변동과<br>원본 출처를 확인합니다.</p><span>수집 시각 · 가격 근거</span></a>
          </div>
        </section>

        <section class="ho-section ho-coverage" aria-labelledby="hoCoverage">
          <div class="ho-section-heading"><div><h2 id="hoCoverage">수집 사업자 현황</h2></div><a class="ho-text-link" href="#/trend">가격 이력 보기</a></div>
          <div class="ho-provider-grid">
            <a v-for="provider in providerCards" :key="provider.id" class="ho-provider" :href="'#/catalog/providers/' + encodeURIComponent(provider.id)">
              <span class="ho-provider-mark" :class="provider.id">{{ provider.mark }}</span>
              <div><h3>{{ provider.name }}</h3><p>{{ provider.summary }}</p></div>
              <span class="ho-provider-state">{{ provider.state }}</span>
            </a>
          </div>
        </section>

        <section class="ho-business">
          <div>
            <p class="hc-eyebrow">사업성 검토</p>
            <h2>GPU 서비스의<br>사업성을 검토합니다.</h2>
            <p>원가와 가동률을 기준으로<br>제안가, 손익, IRR을 산정합니다.</p>
            <div><a class="ho-button" href="#/cost">원가 분석</a></div>
          </div>
          <img src="/static/img/cloud-infrastructure-white.png" alt="흰 배경에 자연스럽게 어우러진 클라우드 서버 인프라 이미지" loading="lazy">
        </section>
        <section class="ho-trust">
          <div><b>가격 단위</b><p>USD / GPU·시간 기준으로<br>구성 전체 요금과 구분합니다.</p></div>
          <div><b>수집 출처</b><p>원본 출처와 수집 시각을<br>상세 비교에서 확인합니다.</p></div>
          <div><b>비교 기준</b><p>같은 지역·상품·계약 조건의<br>확인된 가격을 비교합니다.</p></div>
        </section>
        <footer class="ho-footer"><b>SKALA <span>GPU Market Intelligence</span></b></footer>
      </div>
    </div>
  </section>
</template>
