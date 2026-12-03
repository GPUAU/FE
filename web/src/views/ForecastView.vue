<script setup>
import { ref } from 'vue';
import ForecastChart from '../components/forecast/ForecastChart.vue';
import ForecastControls from '../components/forecast/ForecastControls.vue';
import ForecastDetails from '../components/forecast/ForecastDetails.vue';
import ForecastEvidence from '../components/forecast/ForecastEvidence.vue';
import ForecastTour from '../components/forecast/ForecastTour.vue';
import ForecastVerdict from '../components/forecast/ForecastVerdict.vue';
import { money, ym, pct } from '../components/forecast/forecast-engine.js';
import { useForecast } from '../components/forecast/useForecast.js';

const {
  form,
  tier,
  ctx,
  acc,
  analysis,
  results,
  periods,
  progress,
  running,
  message,
  error,
  history,
  select,
  run,
  tour,
  closeTour,
  from,
} = useForecast();
const evidence = ref(false),
  controls = ref(null);
function exportCsv() {
  const group = acc.value,
    c = ctx.value;
  if (!group || group.sim.n !== c.N) return;
  const rows = group.paths.map((p, i) => {
    const average = p.slice(1).reduce((a, b) => a + b, 0) / c.M;
    const noDrop = group.times[i] > c.M;
    return [
      i + 1,
      noDrop ? '계약 기간 안에 인하 없음' : '인하',
      noDrop ? '' : group.times[i],
      average.toFixed(4),
      group.gains[i].toFixed(0),
    ].join(',');
  });
  const file = new Blob(
    [
      '\uFEFFpath,scenario,drop_month,avg_market_price_usd_per_gpu_hour,fixed_price_effect_usd\n' +
        rows.join('\n'),
    ],
    { type: 'text/csv;charset=utf-8' },
  );
  const url = URL.createObjectURL(file),
    link = document.createElement('a');
  link.href = url;
  link.download = c.MODEL + '_' + c.TIER + '_' + c.M + 'm_proposal_' + c.CONTRACT.toFixed(2) + '_paths.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
  <section id="v-forecast" class="view">
    <div class="mf">
      <div class="mfc mfs contract-review" :data-results="acc || running ? 'ready' : 'idle'">
        <ForecastControls
          ref="controls"
          v-model="form"
          :ctx="ctx"
          :analysis="analysis"
          :progress="progress"
          :message="message"
          :running="running"
          :error="error"
          :complete="!!acc"
          @model="(model) => select(model, form.months)"
          @term="(m) => select(form.model, m)"
          @run="run"
          @tour="tour = true"
        />
        <section v-if="!acc && !running" class="review-baseline">
          <h2>실행 전 비교 기준</h2>
          <div class="baseline-grid">
            <div>
              <span>비교 사업자</span><strong>{{ ctx.selected.name }} {{ ctx.selected.pts.length }}곳</strong
              ><small>공개 견적 기준 · {{ ctx.MD.asOf }}</small>
            </div>
            <div>
              <span>{{ ctx.YR }}년 약정 기준 단가</span><strong>{{ money(ctx.BASE) }}</strong
              ><small>비교군 중앙값 · USD / GPU·시간</small>
            </div>
            <div>
              <span>계약 만료</span><strong>{{ ym(ctx.M) }}</strong
              ><small>{{ ctx.M }}개월 고정 계약</small>
            </div>
          </div>
        </section>
        <div v-if="acc || running" class="review-results">
          <ForecastVerdict
            :ctx="ctx"
            :acc="acc"
            :analysis="analysis"
            :running="running"
            @evidence="evidence = true"
          />
          <section class="mf-chart-panel">
            <div class="mf-chart-heading">
              <div>
                <span class="mf-eyebrow"
                  >{{ ctx.MODEL }} · {{ ctx.GPUS }}장 · 비교 기준 {{ ctx.selected.name }}
                  {{ ctx.selected.pts.length }}곳 · 시나리오 {{ ctx.N.toLocaleString() }}개</span
                >
                <h3>향후 {{ ctx.M }}개월 {{ ctx.MODEL }} 시장 단가 범위와 제안가</h3>
              </div>
              <span class="mf-unit">USD / GPU·시간</span>
            </div>
            <p class="mfs-market">
              지금 시장 · {{ ctx.MD.market }} <small>GetDeploying {{ ctx.MD.asOf }}</small>
            </p>
            <p id="mfsHistNote" class="mfs-hist-note">
              <template v-if="history.status === 'ok'"
                >수집 이력 <b>{{ history.pts.length }}주</b> · 약정 상품 {{ history.offers }}개 ({{
                  history.providers.join(', ')
                }})</template
              >
              <template v-else-if="history.status === 'public'"
                ><span class="mfs-demo-tag">공개 이력</span> GetDeploying {{ ctx.MODEL }} 3년 약정 주간 중앙값{{
                  ctx.M === 60 ? ' (5년 환산)' : ''
                }}
                · CC BY 4.0 ·
                <template v-if="history.reason === 'thin'"
                  >팀 수집 이력은 {{ history.teamProviders.join(', ') }} {{ history.teamProviders.length }}곳뿐이라
                  네오클라우드 {{ ctx.TIERS[0].pts.length }}곳 기준 출발점과 비교할 수 없어 공개 이력으로 표시 ·
                  수집 사업자가 3곳 이상이 되면 수집 시세로 자동 전환</template
                ><template v-else>팀 수집 이력이 쌓이면 수집 시세로 자동 전환</template></template
              >
            </p>
            <div class="mf-chart-tools">
              <div class="mf-legend">
                <span v-if="history.pts.length" class="actual">{{
                  history.status === 'public'
                    ? '공개 시세 이력 (GetDeploying · 3년 약정' + (ctx.M === 60 ? ' → 5년 환산' : '') + ')'
                    : '수집 시세 중앙값 (약정가 · ' + ctx.YR + '년 환산)'
                }}</span>
                <span class="median">시장가 중앙값</span><span class="range">시나리오 중앙 80% 범위</span
                ><span class="contract">제안가</span
                ><span class="rise">최악의 경우 (시장가 +{{ pct(ctx.UP_TRI[2]) }} 유지)</span>
              </div>
            </div>
            <ForecastChart kind="line" :ctx="ctx" :acc="acc" :history="history" />
          </section>
          <ForecastDetails
            :ctx="ctx"
            :acc="acc"
            :analysis="analysis"
            :history="history"
            :results="results"
            :periods="periods"
            :running="running"
            @term="(m) => select(form.model, m)"
            @tier="(id) => (tier = id)"
            @export="exportCsv"
            @cost-input="controls?.openCost()"
          />
        </div>
        <ForecastEvidence v-if="evidence" :ctx="ctx" @close="evidence = false" />
        <ForecastTour v-if="tour" :ctx="ctx" :from="from" @close="closeTour" />
      </div>
    </div>
  </section>
</template>
