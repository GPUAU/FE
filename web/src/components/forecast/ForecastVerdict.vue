<script setup>
import { computed, ref } from 'vue';
import { verdictOf, money, pct, pctIrr, rank, dw, usdW } from './forecast-engine.js';
const props = defineProps(['ctx', 'acc', 'analysis', 'running']);
defineEmits(['evidence']);
const sim = computed(() => props.acc?.sim);
const verdict = computed(() => (sim.value ? verdictOf(sim.value.pos) : null));
const fixed = computed(() => (props.analysis.irrOn() ? pctIrr(props.analysis.irrFixed()) : '—'));
const flip = computed(() => props.analysis.flipCond());
const won = computed(() => {
  const r = props.ctx.fxRate();
  if (!sim.value || r == null) return '';
  const v = sim.value.g50 * r,
    prefix = v < 0 ? '−' : '';
  return Math.abs(v) >= 1e8
    ? `약 ${prefix}${(Math.abs(v) / 1e8).toFixed(1)}억 원`
    : `약 ${prefix}${Math.round(Math.abs(v) / 1e4).toLocaleString()}만 원`;
});
const positions = computed(() => {
  if (!sim.value) return null;
  const { avg10, avg50, avg90 } = sim.value;
  const low = Math.min(avg10, props.ctx.CONTRACT) * 0.9,
    high = Math.max(avg90, props.ctx.CONTRACT) * 1.1;
  const scale = (n) => ((n - low) / (high - low)) * 100;
  let a = scale(avg10),
    b = Math.max(a + 16, scale(avg50)),
    c = Math.max(b + 16, scale(avg90));
  if (c > 100) {
    c = 100;
    b = Math.min(b, c - 16);
    a = Math.min(a, b - 16);
  }
  return {
    band: { left: scale(avg10) + '%', width: scale(avg90) - scale(avg10) + '%' },
    mid: scale(avg50) + '%',
    price: scale(props.ctx.CONTRACT) + '%',
    labels: [a, b, c],
  };
});
const copied = ref('요약 복사');
async function copy() {
  const text = props.analysis.summary();
  try {
    await navigator.clipboard.writeText(text);
    copied.value = '복사했습니다 ✓';
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    document.body.append(field);
    field.select();
    try {
      copied.value = document.execCommand('copy') ? '복사했습니다 ✓' : '복사할 수 없습니다';
    } finally {
      field.remove();
    }
  }
  setTimeout(() => {
    copied.value = '요약 복사';
  }, 1600);
}
</script>
<template>
  <section class="mfs-verdict">
    <div class="review-result-head">
      <h2>판매자 관점의 계약 판단</h2>
      <div class="mfs-v-actions">
        <button id="mfsCopy" type="button" @click="copy" :disabled="!sim || running">{{ copied }}</button
        ><button id="mfsEvidence" @click="$emit('evidence')">산출 근거 · 출처</button>
      </div>
    </div>
    <div class="mfs-v-head">
      <span class="mfs-v-badge" id="mfsBadge" :data-k="sim && sim.n === ctx.N ? verdict.k : 'run'">{{
        sim && sim.n === ctx.N ? verdict.b : '계산 중'
      }}</span>
      <div class="mfs-v-titles">
        <h3 id="mfsPosTitle">{{ verdict?.t || '제안가를 검토하고 있습니다' }}</h3>
        <template v-if="sim"
          ><p id="mfsWin">
            시나리오 {{ sim.n.toLocaleString() }}개 중 <b>{{ pct(sim.win) }}</b
            >에서 고정가 매출이 더 큽니다 ·
            <span class="mfs-nw"
              >고정가에 가장 불리한 10%에서는
              <b>{{ usdW(sim.g10) }} 이상 {{ sim.g10&lt;0?'적습니다':'많습니다' }}</b></span
            >
          </p>
          <p id="mfsNext" v-if="sim.n === ctx.N">
            {{ ctx.YR }}년 제안가 {{ money(ctx.CONTRACT) }} · {{ analysis.nextStep(sim.pos, ctx.CONTRACT) }}
          </p></template
        >
      </div>
    </div>
    <div class="mfs-v-grid">
      <div class="mfs-v-cell">
        <div class="mfs-v-label">
          시장가 판매 대비 매출 증감
          <span
            class="mfs-tip"
            tabindex="0"
            role="img"
            aria-label="고정가 계약 매출에서 매월 시장가로 판매한 매출을 뺀 값"
            title="같은 GPU를 같은 시간만큼 판매한다고 가정해 고정가 계약 매출에서 시장가 판매 매출을 뺀 값입니다. 원가는 반영하지 않습니다."
            >ⓘ</span
          ><i>{{ ctx.M }}개월 누적 · {{ (sim?.n || ctx.N).toLocaleString() }}개 시나리오 중앙값</i>
        </div>
        <strong id="mfsG50">{{ sim ? dw(sim.g50) : '—' }}</strong>
        <div class="mfs-v-sub">
          <span class="mfs-krw" v-if="won">{{ won }}</span
          ><span v-if="sim">불리한 10% {{ dw(sim.g10) }} · 유리한 10% {{ dw(sim.g90) }}</span
          ><span>{{ ctx.GPUS }}장 · 가동률 {{ Math.round(ctx.UTIL * 100) }}% · 원가 미반영</span
          ><span class="mfs-fx" v-if="won">{{ ctx.fxNote() }}</span>
        </div>
      </div>
      <div class="mfs-v-cell">
        <div class="mfs-v-label">고정계약 IRR</div>
        <strong>{{ fixed }}</strong>
        <div class="mfs-v-sub">
          {{
            analysis.irrOn()
              ? '목표 ' + pctIrr(ctx.IRR_IN.tgt) + (ctx.IRR_EX ? ' · 예시 원가 기준' : ' · 입력 원가 기준')
              : '원가 가정 입력 필요'
          }}
        </div>
      </div>
      <div class="mfs-v-cell is-main">
        <div class="mfs-v-label">향후 {{ ctx.M }}개월 시장 단가 대비<i>판정 기준</i></div>
        <strong id="mfsRank">{{ sim ? rank(sim.pos) : '—' }} <small>(비싼 순)</small></strong>
        <div class="mfs-v-sub">
          <span v-if="sim"
            >시장 중앙값 {{ money(sim.avg50) }}보다
            {{ Math.abs(Math.round((ctx.CONTRACT / sim.avg50 - 1) * 100)) }}%
            {{ ctx.CONTRACT >= sim.avg50 ? '높음' : '낮음' }}</span
          ><span>비교 기준 {{ ctx.selected.name }} 사업자</span>
        </div>
      </div>
    </div>
    <details class="review-flip">
      <summary>
        고정가 계약이 불리해지는 조건
        <b
          >{{ ctx.M }}개월 평균 시세가 우리 제안가 {{ money(ctx.CONTRACT) }}/GPU·시간보다 높으면, 매달 시세대로
          받는 편이 매출이 큽니다.</b
        >
      </summary>
      <div class="mfs-flip" :data-k="flip.k">
        <b>고정가 계약이 불리해지는 조건</b><span>{{ flip.d }}</span
        ><small
          >기준: 하락 폭 {{ pct(ctx.SIZE_TRI[1]) }}, 가장 유력한 하락 시점 {{ ctx.TIME_TRI[1] }}개월 · 매달 등락과
          하락 전 상승은 빼고 계산</small
        >
      </div>
    </details>
    <details class="review-rank">
      <summary>시장 단가 분포에서 제안가 위치 보기</summary>
      <div class="mfs-posbar" v-if="positions">
        <div class="mfs-posbar-track">
          <span class="mfs-pb-band" :style="positions.band"></span
          ><span class="mfs-pb-mid" :style="{ left: positions.mid }"></span
          ><span class="mfs-pb-me" :style="{ left: positions.price }">제안가 {{ money(ctx.CONTRACT) }}</span>
        </div>
        <div class="mfs-posbar-scale">
          <span
            v-for="([name, value], i) in [
              ['하위 10%', sim.avg10],
              ['중앙값', sim.avg50],
              ['상위 10%', sim.avg90],
            ]"
            :key="name"
            :style="{ left: positions.labels[i] + '%' }"
            >{{ name }} {{ money(value) }}</span
          >
        </div>
      </div>
    </details>
  </section>
</template>
