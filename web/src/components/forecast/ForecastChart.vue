<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { drawChart } from './forecast-charts.js';

const props = defineProps(['ctx', 'acc', 'history', 'kind']);
const canvas = ref(null),
  divider = ref(0);
let chart;
function draw() {
  chart?.destroy();
  chart = drawChart(canvas.value, props.kind, props.ctx, props.acc, props.history, (value) => {
    divider.value = value;
  });
}
onMounted(draw);
watch(() => [props.ctx, props.acc, props.history], draw, { flush: 'post' });
onBeforeUnmount(() => chart?.destroy());
</script>
<template>
  <div class="mf-canvas-wrap" :class="{ 'mfs-hist': kind === 'bar' }">
    <canvas
      ref="canvas"
      :id="kind === 'line' ? 'mfsMain' : 'mfsHist'"
      role="img"
      :aria-label="kind === 'line' ? '향후 시장 단가 범위와 제안가' : '매출 증감 분포'"
    ></canvas>
    <div
      v-if="!acc && kind === 'line'"
      id="mfsOverlay"
      class="mf-chart-overlay mfs-overlay"
      :style="{ left: divider + 'px' }"
    >
      <strong>시뮬레이션을 실행해 보세요</strong><span>시나리오가 쌓이면서 시장 단가 범위가 그려집니다.</span>
    </div>
    <div v-if="!acc && kind === 'bar'" class="mfs-hist-empty">시뮬레이션 실행 후 표시됩니다</div>
  </div>
</template>
