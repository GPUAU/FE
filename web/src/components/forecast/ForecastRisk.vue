<script setup>
import { computed } from 'vue';
import ForecastChart from './ForecastChart.vue';
import { dw, mil, money, pct, pctIrr, usdW, ym } from './forecast-engine.js';

defineEmits(['export', 'cost-input']);
const props = defineProps({
  ctx: { type: Object, required: true },
  analysis: { type: Object, required: true },
  acc: { type: Object, default: null },
  history: { type: Object, required: true },
  running: Boolean,
});

const sim = computed(() => props.acc?.sim);
const rise = computed(() => props.analysis.riseStats());
const flip = computed(() => props.analysis.flipCond());
const boundary = computed(() => props.analysis.flipPoint());
const irrReady = computed(() => props.analysis.irrOn());
const fixed = computed(() => irrReady.value ? props.analysis.irrFixed() : null);
const targetMet = computed(() => fixed.value != null && fixed.value >= props.ctx.IRR_IN.tgt);
const floor = computed(() => irrReady.value ? props.analysis.irrMinPrice() : null);
const market = computed(() => !sim.value || (props.running && sim.value.n < props.ctx.N) ? null : props.analysis.irrMarket());
const declines = [0.35, 0.42, 0.49];
const sensitivity = computed(() => {
  const { M, BASE, CONTRACT, HOURS } = props.ctx;
  return [3, 6, 12].map(month => ({
    month,
    cases: declines.map(decline => {
      const average = (Math.min(month, M) * BASE + Math.max(0, M - month) * BASE * (1 - decline)) / M;
      const change = (CONTRACT - average) * M * HOURS;
      const rate = CONTRACT / average - 1;
      return { decline, average, change, rate };
    }),
  }));
});
</script>

<template>
  <section id="mfsStress" class="mfs-irr mfs-stress">
    <div class="mfs-irr-head"><b>반대 상황 점검</b><span>가격이 안 떨어지거나 오히려 오르면 어떻게 되는지</span></div>
    <div class="mfs-irr-grid mfs-stress-grid">
      <div :class="{ 'is-warn': flip.k === 'warn' }">
        <span>고정가 계약이 불리해지는 조건</span><strong>{{ flip.t }}</strong>
        <em><template v-if="sim && boundary?.flip > 0">시나리오 {{ sim.n.toLocaleString() }}개 기준으로는 계약 기간 안에 인하가 없는 경우가 {{ pct(boundary.flip) }}를 넘으면 불리 · </template>자세한 조건은 위 판정 카드에 있습니다</em>
      </div>
      <div class="is-rise">
        <span>시장가 상승 시 누적 매출 차이</span><strong>고정가 계약 매출이 {{ usdW(rise.gain) }} {{ rise.gain < 0 ? '적습니다' : '많습니다' }}</strong>
        <em>시장가가 {{ pct(ctx.UP_TRI[2]) }} 오른 뒤 계약 종료까지 유지되면, {{ ctx.YR }}년 동안 시장가로 판매했을 때보다 그만큼 {{ rise.gain < 0 ? '적게' : '더' }} 받습니다.<br><small>{{ pct(ctx.UP_TRI[2]) }}는 상승 폭입니다 · '가격 변동 가정'의 최대 상승 폭에서 바꿀 수 있습니다</small></em>
      </div>
      <div><span>시장가 상승 시 IRR 비교</span>
        <template v-if="rise.irrFixed != null"><strong>{{ pctIrr(rise.irrFixed) }}</strong><em>고정가 IRR은 시세와 무관하게 유지 (목표 {{ pctIrr(ctx.IRR_IN.tgt) }} {{ rise.irrFixed >= ctx.IRR_IN.tgt ? '달성' : '미달' }}) · 시장가로 팔았다면 {{ pctIrr(rise.irrMarket) }}</em></template>
        <template v-else><strong>—</strong><em>수익성(IRR) 가정을 넣으면 고정가 IRR이 목표를 지키는지 보여줍니다</em></template>
      </div>
    </div>
  </section>
  <section id="mfsIrr" class="mfs-irr" :data-k="!irrReady ? 'off' : targetMet ? 'ok' : 'warn'">
    <div v-if="!irrReady" class="mfs-irr-off"><div><b>수익성(IRR) 검토</b><span>원가를 입력하면 이 제안가로 묶었을 때와 시장가로 팔았을 때의 IRR을 비교합니다.</span></div><button id="mfsIrrOpen" type="button" @click="$emit('cost-input')">원가 입력</button></div>
    <template v-else>
      <div class="mfs-irr-head"><b>수익성(IRR) · {{ ctx.YR }}년</b><span>목표 IRR {{ pctIrr(ctx.IRR_IN.tgt) }} · 투자금 {{ mil(ctx.IRR_IN.inv) }} · 연 운영비 {{ mil(ctx.IRR_IN.opex) }}<template v-if="ctx.IRR_IN.salv"> · 잔존가치 {{ mil(ctx.IRR_IN.salv) }}</template></span></div>
      <div class="mfs-irr-grid">
        <div :class="targetMet ? 'is-ok' : 'is-warn'"><span>제안가로 고정 계약 시 IRR</span><strong>{{ pctIrr(fixed) }}</strong><em>{{ fixed == null ? '현금흐름으로 IRR을 정할 수 없습니다' : targetMet ? '목표 IRR 달성 · 시세가 바뀌어도 고정' : '목표 IRR 미달' }}</em></div>
        <div><span>시장가로 판매 시 IRR <small>시나리오 중앙값</small></span><strong>{{ market ? pctIrr(market.p50) : '—' }}</strong><em v-if="market">하위 10% {{ pctIrr(market.p10) }} ~ 상위 10% {{ pctIrr(market.p90) }} · 목표 달성 시나리오 {{ pct(market.hit) }}</em><em v-else>시뮬레이션 실행 후 표시됩니다</em></div>
        <div><span>목표 IRR을 맞추는 최저 제안가</span><strong>{{ money(floor) }}</strong><em>현재 제안가보다 {{ money(Math.abs(ctx.CONTRACT - floor)) }} {{ ctx.CONTRACT >= floor ? '낮아 가격 여유가 있습니다' : '높아 제안가 상향이 필요합니다' }}</em></div>
      </div>
    </template>
  </section>
  <div class="mfc-table-heading"><h3>연차별 판매가 위치</h3><small>연차마다 우리 판매가(제안가)가 그해 평균 시세보다 높을 확률(시나리오 비율) · 높을수록 고정가 계약이 유리</small></div>
  <div id="mfsYears" class="mfs-years">
    <div v-for="year in ctx.YR" :key="year" :class="{ 'is-low': sim && sim.years[year - 1].pos < 0.5 }">
      <span>{{ year }}년차 <small>{{ ym((year - 1) * 12 + 1) }}~{{ ym(year * 12) }}</small></span>
      <template v-if="sim"><strong>시세보다 높을 확률 {{ pct(sim.years[year - 1].pos) }}</strong><em>{{ money(sim.years[year - 1].p10) }}~{{ money(sim.years[year - 1].p90) }} (중앙값 {{ money(sim.years[year - 1].p50) }})</em></template>
      <template v-else><strong>—</strong><em>—</em></template><small>그해 평균 시세 · 가운데 80% 범위(중앙값)</small>
    </div>
  </div>
  <div class="mfc-table-heading mfs-gap"><h3>매출 증감 분포</h3><small>시나리오 {{ ctx.N.toLocaleString() }}개 · 0 초과 시 시장가 대비 매출 증가 <button id="mfsCsv" type="button" class="mfs-link" :disabled="!sim || sim.n !== ctx.N" @click="$emit('export')">시나리오별 CSV ↓</button></small></div>
  <ForecastChart kind="bar" :ctx="ctx" :acc="acc" :history="history" />
  <div class="mfc-table-heading mfs-gap"><h3>가정별 민감도</h3><small>인하 시점·폭 조합별 {{ ctx.M }}개월 평균 단가 대비 제안가 (월별 변동 제외)</small></div>
  <div class="mf-table-wrap"><table>
    <thead><tr><th>{{ ctx.MD.whenCol }}</th><th v-for="size in declines" :key="size">{{ ctx.MODEL }} {{ pct(size) }} 하락</th></tr></thead>
    <tbody>
      <tr v-for="row in sensitivity" :key="row.month" :class="{ 'is-selected': row.month === ctx.TIME_TRI[1] }">
        <td><b>{{ row.month }}개월 뒤</b> <small>{{ ym(row.month) }}</small></td>
        <td v-for="cell in row.cases" :key="cell.decline" :class="{ 'mfs-cell-pick': row.month === ctx.TIME_TRI[1] && cell.decline === ctx.SIZE_TRI[1] }">
          <b>{{ cell.rate >= 0 ? '+' : '−' }}{{ Math.abs(Math.round(cell.rate * 100)) }}%</b> <small>시장 평균 {{ money(cell.average) }} · {{ dw(cell.change) }}</small>
        </td>
      </tr>
    </tbody>
  </table></div>
  <p class="mfc-table-foot">굵은 %는 제안가가 그 가정의 시장 평균 단가보다 얼마나 높은지, 옆 금액은 시장가 판매 대비 매출 증감입니다. 결론을 가장 크게 바꾸는 가정은 계약 기간 안에 인하가 없는 경우의 비중이며, 위 '고정가 계약이 불리해지는 조건'에서 확인할 수 있습니다.</p>
</template>
