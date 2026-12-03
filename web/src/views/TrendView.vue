<script setup>
import { vSectionEnter } from '../directives/workspaceMotion.js';
import { openObservation } from '../stores/evidence.js';
// 가격 이력 (#/trend). 기존 research-workspace.js history().
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import ModelTabs from '../components/catalog/ModelTabs.vue';
import HistoryTools from '../components/trend/HistoryTools.vue';
import { Chart } from '../lib/chart.js';
import { countryLabel, day, downloadCSV, isNumeric as valid, money } from '../lib/format.js';
import { krwCompact } from '../lib/fx.js';
import { buildHistoryRange, smoothHistoryRange } from '../lib/history-range.js';
import { historyTicks, historyZoom } from '../lib/history-zoom.js';
import { marketSnapshot, resetMarketCache } from '../lib/market-data.js';
import { modelHistory, resetModelHistory } from '../lib/model-history.js';
import { officialPricingLink } from '../lib/official-pricing-links.js';
import { distinctCount as count, providerRank, selectOptions as options } from '../lib/providers.js';
import { fxState } from '../stores/fx.js';
import { historyState as H, leaveHistory } from '../stores/research.js';

const MT = { ON_DEMAND: '온디맨드', SPOT: '스팟', '1_YEAR': '1년 약정', '3_YEAR': '3년 약정' };
const snapshot = shallowRef(null), historyRows = shallowRef([]), failures = ref([]), error = ref(''), busyModel = ref('');
const canvas = ref(null), root = ref(null);
let chart = null;

function productNames(candidates) {
  const names = new Map();
  for (const offer of candidates) {
    const name = (offer.spring ? offer.provider_product_name : offer.original_product_name)?.trim();
    if (name && offer.offer_id != null) names.set(String(offer.offer_id), name);
  }
  return names;
}
const named = (rows, names) => rows.map(row => {
  const name = row.original_product_name?.trim() || names.get(String(row.offer_id)) || null;
  return name === row.original_product_name ? row : { ...row, original_product_name: name };
});

const requestedModel = ref(H.model);
let requestId = 0;
async function load() {
  const ticket = ++requestId;
  const model = requestedModel.value;
  busyModel.value = model;
  error.value = '';
  failures.value = [];
  try {
    const [snap, history] = await Promise.all([marketSnapshot(), modelHistory(model)]);
    if (ticket !== requestId) return;
    if (model !== H.model) Object.assign(H, { model, provider: 'ALL', region: 'ALL', offer: 'ALL', page: 0 });
    snapshot.value = snap;
    historyRows.value = named(history.history, productNames(snap.comparison.candidates));
    failures.value = history.historyFailures || [];
  } catch (e) {
    if (ticket === requestId) error.value = e.message;
  } finally {
    if (ticket === requestId) busyModel.value = '';
  }
}
load();
onBeforeUnmount(() => {
  requestId++;
  chart?.destroy();
  leaveHistory();
});

function selectModel(model) {
  if (model === requestedModel.value) return;
  requestedModel.value = model;
  load();
}
function reload() {
  resetMarketCache();
  resetModelHistory();
  snapshot.value = null;
  load();
}

const candidates = computed(() => snapshot.value?.comparison.candidates || []);
const source = computed(() => historyRows.value.filter(r => r.model_name === H.model && r.term === H.term));
const provider = computed(() => H.provider !== 'ALL' && !source.value.some(r => r.provider_name === H.provider) ? 'ALL' : H.provider);
const region = computed(() => H.region !== 'ALL' && !source.value.some(r => (provider.value === 'ALL' || r.provider_name === provider.value) && r.region_code === H.region) ? 'ALL' : H.region);
const pool = computed(() => source.value.filter(r => (provider.value === 'ALL' || r.provider_name === provider.value) && (region.value === 'ALL' || r.region_code === region.value)));
const ids = computed(() => [...new Set(pool.value.map(r => String(r.offer_id)))]);
const offer = computed(() => H.offer !== 'ALL' && !ids.value.includes(H.offer) ? 'ALL' : H.offer);
watch([historyRows, provider, region, offer], ([, validProvider, validRegion, validOffer]) => {
  if (snapshot.value) Object.assign(H, { provider: validProvider, region: validRegion, offer: validOffer });
});
const rows = computed(() => {
  const q = H.q.trim().toLowerCase();
  return pool.value.filter(r => offer.value === 'ALL' || String(r.offer_id) === offer.value)
    .filter(r => !q || `${r.provider_name} ${r.original_product_name} ${r.region_code} ${r.contract_product_type}`.toLowerCase().includes(q))
    .sort((a, b) => Date.parse(b.chart_at) - Date.parse(a.chart_at));
});
const plotted = computed(() => rows.value.filter(r => valid(r.price) && Number.isFinite(Date.parse(r.chart_at))));
const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / 20)));
const page = computed(() => Math.min(H.page, pages.value - 1));
const summary = computed(() => buildHistoryRange(plotted.value));
const tabRows = computed(() => candidates.value.filter(r => !['1_YEAR', '3_YEAR'].includes(H.term) || r.commitment_months === (H.term === '1_YEAR' ? 12 : 36)));
const tabTerm = computed(() => H.term === 'ON_DEMAND' ? 'on_demand' : H.term === 'SPOT' ? 'spot' : 'commitment');

function regionOptions(list) {
  const byRegion = new Map();
  for (const row of list) {
    if (!row.region_code) continue;
    const code = String(row.region_code);
    if (!byRegion.has(code)) byRegion.set(code, new Set());
    const country = String(row.country_code || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(country) && !['ZZ', 'XX'].includes(country)) byRegion.get(code).add(country);
  }
  return [['ALL', '전체'], ...[...byRegion.keys()].sort().map(code => [code, ([...byRegion.get(code)].map(countryLabel).join(' / ') || '국가 미확인') + ' · ' + code])];
}
const providerOptions = computed(() => options(source.value, 'provider_name'));
const regionChoices = computed(() => regionOptions(source.value.filter(r => provider.value === 'ALL' || r.provider_name === provider.value)));
const offerOptions = computed(() => [['ALL', '선택 조건의 모든 오퍼'], ...ids.value.map(id => {
  const r = pool.value.find(row => String(row.offer_id) === id);
  return [id, `${r.provider_name} · ${r.original_product_name || '상품명 미확인'} · ${r.region_code || '리전 미확인'}`];
})]);
const note = computed(() => !summary.value.length ? '선택한 조건의 가격 관측 기록이 없습니다.'
  : '선은 날짜별 중앙값입니다. KST 기준 오퍼별 당일 마지막 유효 관측을 집계합니다. 날짜마다 포함된 상품·지역이 달라질 수 있습니다. 곡선은 관측일 사이를 연결한 시각적 안내입니다.');
const chartDesc = computed(() => `${plotted.value.length.toLocaleString()}개 유효 관측 · ${count(rows.value, 'offer_id')}개 오퍼 · ${rows.value.length ? day(rows.value.at(-1).chart_at) + ' ~ ' + day(rows.value[0].chart_at) : '기간 미확보'} · KST`);

// 기록 요약 (기존 historyRecordSummary)
const record = computed(() => {
  const offers = new Set(), providers = new Set();
  let latest = -Infinity;
  for (const row of rows.value) {
    if (row.offer_id != null && String(row.offer_id).trim()) offers.add(String(row.offer_id));
    const name = String(row.provider_name ?? '').trim();
    if (name) providers.add(name);
    const collected = Date.parse(row.collected_at);
    if (Number.isFinite(collected)) latest = Math.max(latest, collected);
  }
  const names = [...providers].sort((a, b) => providerRank(a) - providerRank(b) || a.localeCompare(b, 'ko'));
  return [
    ['가격 관측 기록', rows.value.length.toLocaleString() + '건', '조회 조건에 맞는 전체 기록'],
    ['가격을 수집한 상품', offers.size.toLocaleString() + '개', '같은 판매 조건의 반복 수집은 1개로 집계'],
    ['기록에 포함된 사업자', names.length.toLocaleString() + '곳', names.length ? names.join(' · ') : '해당 사업자 없음'],
    ['최근 수집 일시', Number.isFinite(latest) ? day(latest) : '—', Number.isFinite(latest) ? new Date(latest).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' KST' : '수집 시각 없음'],
  ];
});

// 표의 한 줄 (기존 historyTableRow)
const unitPrice = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const collectedTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
function tableRow(row) {
  const contracts = { ON_DEMAND: '온디맨드', SPOT: '스팟', COMMITMENT: '장기약정' };
  const type = row.contract_type || row.term;
  const contract = contracts[type] || MT[row.term] || '계약 유형 미확인';
  const months = Number(row.commitment_months), gpus = Number(row.gpu_count), collected = Date.parse(row.collected_at);
  return {
    contract, extra: row.contract_product_type && row.contract_product_type !== contract ? row.contract_product_type : '',
    duration: months > 0 ? months + '개월' : type === 'ON_DEMAND' || type === 'SPOT' ? '기간 약정 없음' : '약정 기간 미확인',
    gpus: gpus > 0 ? gpus + ' GPU' : 'GPU 수 미확인',
    price: valid(row.price) ? unitPrice.format(row.price) : '—',
    collected: Number.isFinite(collected) ? collectedTime.format(collected) : '수집 시각 미확인',
    source: row.source_label === 'Spring 저장 관측' ? '저장된 관측' : row.source_label,
    pricingUrl: officialPricingLink(row)?.url || '',
  };
}
const pageRows = computed(() => rows.value.slice(page.value * 20, (page.value + 1) * 20).map(row => ({ row, view: tableRow(row) })));

function set(key, value) {
  H[key] = value;
  H.page = 0;
  if (key === 'term') H.provider = 'ALL';
  if (['term', 'provider'].includes(key)) { H.region = 'ALL'; H.offer = 'ALL'; }
}
function csv() {
  downloadCSV('GPU_price_history.csv', ['관측ID', '사업자', '모델', '상품', '리전', '계약', '표시기준UTC', '수집UTC', 'USD_GPU시간', '출처'],
    rows.value.map(r => [r.observation_id, r.provider_name, r.model_name, r.original_product_name, r.region_code, r.contract_product_type, r.chart_at, r.collected_at, r.price, r.original_url]));
}

const scopeLabel = computed(() => {
  const providers = [...new Set(plotted.value.map(r => r.provider_name).filter(Boolean))], regions = [...new Set(plotted.value.map(r => r.region_code).filter(Boolean))];
  return (provider.value !== 'ALL' ? provider.value : providers.length === 1 ? providers[0] : '전체 사업자') + ' · ' + (region.value !== 'ALL' ? region.value : regions.length === 1 ? regions[0] : '전체 리전');
});
const el = selector => root.value.querySelector(selector);
const legend = computed(() => `${summary.value.length}개 관측일 · ${H.model} · ${MT[H.term]}${summary.value.length === 1 ? ' · 관측일이 1개여서 점으로 표시합니다.' : ''}`);
function drawChart() {
  chart?.destroy();
  chart = null;
  const points = summary.value;
  if (!plotted.value.length || !canvas.value || !root.value) return;
  const curve = smoothHistoryRange(points), first = points[0].x, last = points.at(-1).x;
  const fullMin = first === last ? first - 86400000 : first, fullMax = first === last ? last + 86400000 : last;
  const base = { pointRadius: 0, pointHoverRadius: 0, pointHitRadius: 12, tension: 0, spanGaps: true };
  const datasets = [{
    ...base, label: '일별 중앙값', data: curve.map(p => ({ ...p, y: p.median })),
    borderColor: '#ef4b23', borderWidth: 2.5, fill: 'start', pointRadius: points.length === 1 ? 4 : 0,
    backgroundColor: context => {
      const { ctx, chartArea } = context.chart;
      if (!chartArea) return 'rgba(239,75,35,.07)';
      const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
      gradient.addColorStop(0, 'rgba(239,75,35,.14)');
      gradient.addColorStop(1, 'rgba(239,75,35,.02)');
      return gradient;
    },
  }];
  chart = new Chart(canvas.value, {
    type: 'line',
    plugins: [historyZoom({ reset: el('#rwHistoryZoomReset'), zoomIn: el('#rwHistoryZoomIn'), zoomOut: el('#rwHistoryZoomOut'), status: el('#rwHistoryZoomStatus'), format: day, summary: points, curve, fullMin, fullMax, scopeLabel: scopeLabel.value, medianOnly: true, presets: [...root.value.querySelectorAll('[data-history-days]')] })],
    data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', axis: 'x', intersect: false },
      scales: {
        x: { type: 'linear', min: Math.max(fullMin, fullMax - 30 * 86400000), max: fullMax, afterBuildTicks: axis => { axis.ticks = historyTicks(axis.min, axis.max); }, grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 7, maxRotation: 0, color: '#798393', padding: 10, callback(v) { return this.max - this.min <= 2 * 86400000 ? day(v).slice(5) + ' ' + new Date(v + 9 * 3600000).toISOString().slice(11, 16) : day(v).slice(5); } } },
        y: { beginAtZero: false, grid: { color: '#f0f1f4' }, border: { display: false }, ticks: { maxTicksLimit: 6, color: '#798393', padding: 12, callback: v => '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) } },
      },
      plugins: { legend: { display: false }, tooltip: { enabled: false, backgroundColor: '#252c38', padding: 12, itemSort: (a, b) => b.datasetIndex - a.datasetIndex, callbacks: { title: items => day(items[0].parsed.x) + ' · KST', label: c => c.dataset.label + ': ' + money(c.parsed.y) + ' / GPU·시간', footer: items => '당일 관측 ' + items[0].raw.count + '개 오퍼 · 오퍼별 마지막 유효 관측' } } },
    },
  });
  canvas.value.setAttribute('aria-label', H.model + ' 일별 중앙값 가격 추이. 아래 음영은 가격 범위가 아닌 시각적 강조입니다. 마우스를 올리면 중앙값·최댓값·최솟값 표시. Enter로도 확인, Esc로 닫기. 휠로 확대·축소, 드래그로 기간 이동.');
}
// 조건이 바뀌면 그래프를 새로 만든다 (확대 상태도 처음으로).
const chartKey = computed(() => snapshot.value ? [H.model, H.term, provider.value, region.value, offer.value, H.q, plotted.value.length, historyRows.value.length].join('|') : '');
watch([chartKey, canvas, historyRows], drawChart, { flush: 'post' });
</script>

<template>
  <section id="v-trend" ref="root" class="view">
    <div v-if="error" class="mv cp-page rw-page">
      <header class="cp-hero"><span class="banner-label">시세 변동 추이</span><h1>자료 <em>조회 실패</em></h1><p>연결 상태를 확인한 뒤 다시 시도해 주세요.</p></header>
      <div class="rw-empty"><p>{{ error }}</p><button id="rwRetry" class="mv-btn" type="button" @click="load">다시 조회</button></div>
    </div>
    <div v-else-if="!snapshot" class="mv cp-page rw-page">
      <header class="cp-hero"><span class="banner-label">시세 변동 추이</span><h1>GPU <em>가격 이력</em></h1><p>수집 시점별 가격 변동과 원본 출처를 제공합니다.</p></header>
      <div class="rw-loading" role="status">저장된 자료를 불러오고 있습니다.</div>
    </div>
    <div v-else class="mv cp-page rw-page">
      <header class="cp-hero"><span class="banner-label">시세 변동 추이</span><h1>GPU <em>가격 이력</em></h1><p>수집 시점별 가격 변동과 원본 출처를 제공합니다.</p></header>
      <ModelTabs :models="snapshot.market.models" :selected="H.model" attr="data-rw-history-model" :rows="tabRows" :term="tabTerm" :busy="busyModel" @select="selectModel" />
      <div class="cp-filterbar rw-history-filters">
        <label>계약 유형<select id="rwHistoryTerm" :value="H.term" @change="set('term', $event.target.value)"><option v-for="(label, key) in MT" :key="key" :value="key">{{ label }}</option></select></label>
        <label>사업자<select id="rwHistoryProvider" :value="provider" @change="set('provider', $event.target.value)"><option v-for="[key, label] in providerOptions" :key="key" :value="key">{{ label }}</option></select></label>
        <label>리전<select id="rwHistoryRegion" :value="region" @change="set('region', $event.target.value)"><option v-for="[key, label] in regionChoices" :key="key" :value="key">{{ label }}</option></select></label>
      </div>
      <div class="rw-history-detail-filters">
        <label>개별 오퍼<select id="rwHistoryOffer" :value="offer" @change="set('offer', $event.target.value)"><option v-for="[key, label] in offerOptions" :key="key" :value="key">{{ label }}</option></select></label>
        <label class="cp-search"><span>검색</span><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input id="rwHistorySearch" type="search" placeholder="예: AWS, p6-b300, us-west-2" :value="H.q" @input="set('q', $event.target.value)"></div></label>
      </div>
      <div class="cp-context"><p><b>참고 자료</b>{{ note }}</p></div>
      <div v-if="failures.length" class="rw-warning" role="status">일부 모델 이력 조회 실패: {{ failures.map(r => r.model + ' (' + r.reason + ')').join(' · ') }}</div>
      <HistoryTools v-if="!plotted.length" :key="`t${chartKey}`" />
      <section v-section-enter class="rw-chart-card" :class="{ 'history-price-card': plotted.length }" aria-labelledby="rwHistoryChartTitle">
        <div class="cp-results-head"><div><h2 id="rwHistoryChartTitle">가격 변동 이력</h2><p>{{ chartDesc }}</p></div><span class="rw-muted">USD / GPU·시간</span></div>
        <HistoryTools v-if="plotted.length" :key="`t${chartKey}`" :legend="legend" />
        <div id="rwHistoryChartArea" :key="chartKey" class="rw-chart">
          <canvas v-if="plotted.length" id="rwHistoryChart" ref="canvas" role="img" aria-label="가격 변동 이력. 정확한 가격과 상품 조건은 아래 목록에서 확인하세요."></canvas>
          <div v-else class="rw-empty"><strong>그래프로 표시할 관측 기록이 없습니다.</strong><p>미확보는 0원이나 미판매를 뜻하지 않습니다. 다른 조건을 선택해 주세요.</p></div>
        </div>
      </section>
      <div v-if="!plotted.length" id="rwHistoryLegend" role="group" aria-label="가격 그래프 범례" style="display:flex;flex-wrap:wrap;gap:8px 12px;padding:16px 0"></div>
      <div class="rw-chart-note">최근 730일 범위에서 조회한 자료입니다. {{ rows.length - plotted.length }}개 환산 불가·시각 미확인 기록은 그래프에서 제외됩니다.<button id="rwHistoryReload" class="rw-text-button" type="button" @click="reload">저장 데이터 다시 조회</button></div>
      <section class="rw-history-records" aria-labelledby="rwHistoryRecordTitle">
        <div class="cp-results-head"><div><h2 id="rwHistoryRecordTitle">가격 관측 기록</h2><p>표와 요약은 조회 조건에 맞는 모든 페이지의 기록을 포함합니다. 그래프에서 기간을 바꿔도 이 범위는 유지됩니다.</p></div><button id="rwHistoryCSV" class="mv-btn" type="button" @click="csv">전체 선택 기록 CSV</button></div>
        <div class="rw-record-summary" role="group" aria-label="가격 관측 기록 요약"><div v-for="[label, value, desc] in record" :key="label"><span>{{ label }}</span><strong>{{ value }}</strong><p>{{ desc }}</p></div></div>
        <p class="rw-history-fx">원화는 상단 USD/KRW 환율로 다시 계산한 참고값이며, 수집 당시의 원화 가격이 아닙니다.</p>
        <div class="mv-tablebox" tabindex="0" role="region" aria-label="가격 관측 기록 표">
          <table class="mv-table rw-history-table">
            <thead><tr><th v-for="label in ['GPU / 상품', '사업자 / 리전', '계약 조건', 'GPU·시간당 가격', '수집 시각 · KST', '출처 / 상세']" :key="label" scope="col">{{ label }}</th></tr></thead>
            <tbody>
              <tr v-for="{ row, view } in pageRows" :key="row.observation_id">
                <td><b>{{ row.model_name }}</b><span>{{ row.original_product_name || '상품명 미확인' }}</span><span>{{ view.gpus }}</span></td>
                <td><b>{{ row.provider_name || '사업자 미확인' }}</b><span>{{ row.region_code || '리전 미확인' }}</span></td>
                <td>{{ view.contract }}<span v-if="view.extra">{{ view.extra }}</span><span>{{ view.duration }}</span></td>
                <td class="rw-history-price">{{ view.price }}<small v-if="valid(row.price)" class="rw-history-krw">{{ krwCompact(row.price, null, fxState.fx, fxState.manual) }}</small></td>
                <td>{{ view.collected }}<span v-if="view.source">{{ view.source }}</span></td>
                <td><button class="mv-btn" type="button" :data-observation="row.observation_id" :data-history-pricing-url="view.pricingUrl" @click="openObservation(row.observation_id, view.pricingUrl, $event.currentTarget)">상세</button></td>
              </tr>
              <tr v-if="!pageRows.length"><td colspan="6"><div class="rw-empty"><strong>선택한 조건의 관측 기록이 없습니다.</strong><p>미확보는 0원이나 미판매를 뜻하지 않습니다. 다른 조건을 선택해 주세요.</p></div></td></tr>
            </tbody>
          </table>
        </div>
        <div class="cp-pager"><button id="rwHistoryPrev" class="mv-btn" type="button" :disabled="page === 0" @click="H.page = page - 1">이전</button><span>{{ page + 1 }} / {{ pages }}</span><button id="rwHistoryNext" class="mv-btn" type="button" :disabled="page + 1 >= pages" @click="H.page = page + 1">다음</button></div>
      </section>
    </div>
  </section>
</template>
