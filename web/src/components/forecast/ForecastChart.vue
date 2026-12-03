<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { chartConfig } from './forecast-charts.js';
import { Chart } from '../../lib/chart.js';

const props = defineProps(['ctx', 'acc', 'history', 'kind']);
const canvas = ref(null);
let chart;
function draw() {
  const config = chartConfig(canvas.value, props.kind, props.ctx, props.acc, props.history);
  if (!chart) {
    chart = new Chart(canvas.value, config);
    return;
  }
  chart.data.labels = config.data.labels;
  config.data.datasets.forEach((dataset, i) => Object.assign(chart.data.datasets[i], dataset));
  chart.options = config.options;
  chart.config.plugins.splice(0, chart.config.plugins.length, ...config.plugins);
  chart.update('none');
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
    <div v-if="!acc && kind === 'bar'" class="mfs-hist-empty">시뮬레이션 실행 후 표시됩니다</div>
  </div>
</template>
