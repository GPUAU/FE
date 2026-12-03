<script setup>
import { vSectionEnter } from '../../directives/workspaceMotion.js';
// 모델 상세의 '가격 추이' 카드 (기존 research-workspace.js catalogTrendCard + renderCatalogTrend)
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Chart } from '../../lib/chart.js';
import { day, money } from '../../lib/format.js';
import { modelHistory } from '../../lib/model-history.js';
import { createWeeklyHover } from '../../lib/price-history-hover.js';
import { weeklyPriceHistory } from '../../lib/price-history-median.js';
import { catalogState } from '../../stores/catalog.js';

const props = defineProps({
  model: { type: String, required: true },
  provider: { type: String, default: 'ALL' },
  country: { type: String, default: 'ALL' },
  region: { type: String, default: 'ALL' },
  candidates: { type: Array, default: () => [] },
});
// 모델별로 고른 약정 기준을 기억한다 (화면을 다시 열어도 유지).
catalogState.trendChoices[props.model] ||= { months: '36', payment: 'NO_UPFRONT' };
const choice = catalogState.trendChoices[props.model];
const months = ref(choice.months), payment = ref(choice.payment);
const canvas = ref(null);
const snapshot = shallowRef(null), failed = ref(false), loading = ref(true);
let chart = null;

const colors = ['#3867ff', '#f47725', '#19a35b'];
const labels = computed(() => ['온디맨드', `${Number(months.value) / 12}년 약정`, '스팟']);
const result = computed(() => {
  if (!snapshot.value) return null;
  const countries = new Map(props.candidates.map(r => [r.provider_name + '|' + r.region_code, r.country_code]));
  return weeklyPriceHistory(snapshot.value.history, { model: props.model, provider: props.provider, countries, country: props.country || 'ALL', region: props.region || 'ALL', months: months.value, payment: payment.value, windowMonths: 3 });
});
const hasData = computed(() => result.value?.series.some(s => s.latest));
const providers = computed(() => {
  const all = snapshot.value?.catalog.providers.map(p => p.name) || [];
  return props.provider === 'ALL' ? all : all.filter(name => name === props.provider);
});
const breakdown = computed(() => providers.value.map(name => ({
  name,
  cells: result.value.series.map(series => result.value.providerSeries.find(s => s.type === series.type && s.provider === name)?.points.find(p => p.x === series.latest?.x && p.y != null)),
})));
const status = computed(() => {
  if (failed.value) return '상품 목록은 계속 확인할 수 있습니다.';
  if (!snapshot.value) return '';
  const failure = (snapshot.value.historyFailures || []).some(r => r.model === props.model);
  return `전체 등록 ${snapshot.value.catalog.providers.length}개 사업자 · 요금제별 집계 수는 가격 아래 표시${failure ? ' · 일부 이력 조회 실패' : ''}`;
});
const ariaLabel = computed(() => !result.value ? `${props.model} 온디맨드·약정·스팟 주별 중앙값 추이`
  : props.model + ' 최근 3개월 사업자 중앙값 추이. ' + result.value.series.map((s, i) => labels.value[i] + ': ' + (s.latest ? money(s.latest.y) + ' USD, ' + s.latest.providers + '개 사업자, ' + day(s.latest.x) + ' 시작 주' : '이력 미확보')).join('. '));

function draw() {
  chart?.destroy();
  chart = null;
  if (!canvas.value || !hasData.value) return;
  const data = result.value;
  chart = new Chart(canvas.value, {
    type: 'line',
    plugins: [createWeeklyHover({ series: data.series, labels: labels.value, colors, money, day })],
    data: { datasets: data.series.map((s, i) => ({ label: labels.value[i], data: s.points.filter(p => p.y != null), borderColor: colors[i], backgroundColor: colors[i], borderDash: i ? [5, 4] : [], borderWidth: 2, pointRadius: 2, pointHoverRadius: 5, pointHitRadius: 10, tension: 0, spanGaps: false })) },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'nearest', intersect: false },
      scales: {
        x: { type: 'linear', min: data.series[0].points[0].x, max: data.end, grid: { color: '#eef0f4' }, border: { display: false, dash: [2, 4] }, ticks: { maxTicksLimit: 5, font: { size: 10 }, color: '#8992a2', callback: v => day(v).slice(5) } },
        y: { beginAtZero: true, border: { display: false, dash: [2, 4] }, grid: { color: '#eef0f4' }, ticks: { maxTicksLimit: 5, font: { size: 10 }, color: '#8992a2', callback: v => '$' + v } },
      },
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
    },
  });
}

async function load() {
  loading.value = true;
  try {
    snapshot.value = await modelHistory(props.model);
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
load();
watch([result, canvas], async () => {
  choice.months = months.value;
  choice.payment = payment.value;
  await nextTick();
  draw();
});
onBeforeUnmount(() => chart?.destroy());
</script>

<template>
  <section v-section-enter class="rw-catalog-trend rw-median-card" :aria-label="`${model} 사업자별 가격 추이`">
    <div class="rw-mini-heading"><h2>가격 추이</h2><span>최근 3개월</span></div>
    <p class="rw-median-subtitle">사업자 중앙값 기준 · USD / GPU·시간</p>
    <div id="rwCommitmentControls" class="rw-median-controls">
      <span>약정 기준</span>
      <select id="rwTrendMonths" v-model="months" aria-label="그래프 약정기간"><option value="12">1년 약정</option><option value="36">3년 약정</option><option value="60">5년 약정</option></select>
      <select id="rwTrendPayment" v-model="payment" aria-label="그래프 선납 조건"><option value="NO_UPFRONT">선납 없음</option><option value="PARTIAL_UPFRONT">부분 선납</option><option value="ALL_UPFRONT">전액 선납</option></select>
    </div>
    <div id="rwCatalogTrendArea" class="rw-mini-plot">
      <div v-if="failed" class="rw-mini-empty"><strong>가격 이력을 불러오지 못했습니다.</strong><a href="#/trend">가격 이력에서 다시 조회 →</a></div>
      <template v-else>
        <canvas id="rwCatalogTrend" ref="canvas" role="img" :aria-label="ariaLabel" :hidden="!loading && !hasData"></canvas>
        <p v-if="loading" id="rwCatalogTrendLoading" role="status">가격 이력 불러오는 중…</p>
        <div v-else-if="!hasData" class="rw-mini-empty"><strong>선택 조건의 가격 이력 미확보</strong><span>데이터가 확보되면 추이를 표시합니다.</span></div>
      </template>
    </div>
    <div id="rwTrendMetrics" class="rw-median-metrics" aria-live="polite">
      <template v-if="result">
        <div v-for="(s, i) in result.series" :key="s.type" :style="`--trend-color:${colors[i]}`">
          <span><i aria-hidden="true"></i>{{ labels[i] }}</span>
          <strong>{{ s.latest ? money(s.latest.y) : '—' }}</strong>
          <small>{{ s.latest ? day(s.latest.x).slice(5) + ' 시작 주 · ' + s.latest.providers + '개 사업자' : '이력 미확보' }}</small>
        </div>
      </template>
    </div>
    <p id="rwCatalogTrendStatus" class="rw-mini-status" role="status">{{ status }}</p>
    <details class="rw-median-method">
      <summary>사업자별 내역 · 집계 기준</summary>
      <div id="rwProviderBreakdown">
        <template v-if="result">
          <table class="rw-breakdown-table">
            <caption>유형별 최근 관측 주의 사업자 중앙값 · USD / GPU·시간</caption>
            <thead><tr><th>사업자</th><th v-for="label in labels" :key="label">{{ label }}</th></tr></thead>
            <tbody><tr v-for="row in breakdown" :key="row.name"><td>{{ row.name }}</td><td v-for="(p, i) in row.cells" :key="i">{{ p ? money(p.y) : '미확보' }}</td></tr></tbody>
          </table>
          <p>미확보는 해당 집계 주·선택 조건의 관측값이 없다는 뜻이며, 미판매를 의미하지 않습니다.</p>
        </template>
      </div>
      <p>상품별 주간 마지막 관측값 → 사업자별 중앙값 → 사업자 중앙값들의 중앙값으로 계산합니다. 각 사업자에 같은 비중을 적용합니다. 월요일 시작(KST) 기준이며, 선은 실제 관측된 주간 중앙값 사이를 연결한 시각적 안내입니다. 관측이 없는 주의 가격을 채우지 않으며, 주마다 집계 사업자·상품이 달라질 수 있습니다. 아래 내역은 대표 가격과 같은 주의 표본입니다. 리전·상품 구성 차이를 포함한 참고 시세이며, 동일 상품의 가격 변동률이나 요금제 간 할인율은 아닙니다. 목록의 사업자·국가·리전 필터가 적용됩니다. 계약 유형·검색·상세 비교 조건은 그래프와 별도입니다.</p>
    </details>
  </section>
</template>
