<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { barLayout, labelOf, lineHover, lineLayout, seriesColor, titleOf } from '../../lib/query-result-chart.js';

const props = defineProps({
  plan: { type: Object, required: true },
  rows: { type: Array, required: true },
  compact: { type: Boolean, default: false },
});
const host = ref(null);
const width = ref(0);
const line = computed(() =>
  props.plan.type === 'line' ? lineLayout(props.plan, props.rows, props.compact, width.value) : null,
);
const bar = computed(() =>
  props.plan.type === 'bar' ? barLayout(props.plan, props.rows, props.compact, width.value) : null,
);
const tooltip = ref(null);
const tipElement = ref(null);
const crosshair = ref(null);
const coords = ref({});
let observer;
function resize() {
  width.value = host.value?.clientWidth || 0;
}
function clear() {
  tooltip.value = null;
  crosshair.value = null;
}
async function show(data, x, y) {
  tooltip.value = data;
  await nextTick();
  if (!tipElement.value) return;
  const size = tipElement.value?.offsetWidth || 0;
  const left = x + size + 12 > window.innerWidth - 8 ? x - size - 12 : x + 12;
  coords.value = { left: Math.max(8, left) + 'px', top: y - 8 + 'px' };
}
function hoverLine(event) {
  const graph = line.value;
  const rect = event.currentTarget.getBoundingClientRect();
  const point = lineHover(graph, ((event.clientX - rect.left) / rect.width) * graph.W, props.plan.y);
  if (!point) return clear();
  crosshair.value = point.x;
  show(point, rect.left + (point.x / graph.W) * rect.width, event.clientY);
}
onMounted(() => {
  resize();
  observer = new ResizeObserver(resize);
  observer.observe(host.value);
  window.addEventListener('scroll', clear, true);
});
onUnmounted(() => {
  observer?.disconnect();
  window.removeEventListener('scroll', clear, true);
});
watch(() => [props.plan, props.rows, width.value], clear);
</script>
<template>
  <div ref="host" class="qrc-viz">
    <template v-if="line">
      <div v-if="line.lines.length > 1 || compact" class="qrc-legend">
        <span v-for="series in line.lines" :key="series.name"
          ><i :style="{ background: series.color }"></i>{{ series.name
          }}<b v-if="compact && series.value != null">{{ series.label }}</b></span
        >
      </div>
      <div class="qrc-chart">
        <svg
          :width="line.W"
          :height="line.H"
          :viewBox="`0 0 ${line.W} ${line.H}`"
          role="img"
          :aria-label="labelOf(plan.y) + ' 추이'"
          @mousemove="hoverLine"
          @mouseleave="clear"
        >
          <g class="qrc-grid">
            <template v-for="tick in line.yTicks" :key="tick.y">
              <line :x1="line.m.l" :x2="line.W - line.m.r" :y1="tick.y" :y2="tick.y" />
              <text class="qrc-tick" :x="line.m.l - 6" :y="tick.y + 4" text-anchor="end">{{ tick.text }}</text>
            </template>
          </g>
          <text
            v-for="tick in line.xTicks"
            :key="tick.x"
            class="qrc-tick"
            :x="tick.x"
            :y="line.H - 6"
            :text-anchor="tick.anchor"
          >
            {{ tick.text }}
          </text>
          <template v-for="series in line.lines" :key="series.name">
            <g v-if="series.d">
              <path
                :d="series.d"
                fill="none"
                :stroke="series.color"
                stroke-width="2"
                stroke-linejoin="round"
                stroke-linecap="round"
              />
              <circle
                :cx="line.endX"
                :cy="series.y"
                :r="compact ? 3.5 : 4"
                :fill="series.color"
                stroke="var(--qrc-surface)"
                stroke-width="2"
              />
            </g>
          </template>
          <template v-if="!compact">
            <text v-for="(label, i) in line.labels" :key="i" class="qrc-dlabel" :x="line.endX + 9" :y="label.y + 4">
              {{ label.text }}
            </text>
          </template>
          <line
            v-if="crosshair != null"
            class="qrc-xh"
            :x1="crosshair"
            :x2="crosshair"
            :y1="line.m.t"
            :y2="line.H - line.m.b"
          />
          <rect
            class="qrc-hit"
            :x="line.m.l"
            :y="line.m.t"
            :width="line.W - line.m.l - line.m.r"
            :height="line.H - line.m.t - line.m.b"
            fill="transparent"
          />
        </svg>
      </div>
    </template>
    <div v-else-if="bar" class="qrc-chart">
      <svg :width="bar.W" :height="bar.H" :viewBox="`0 0 ${bar.W} ${bar.H}`" role="img" :aria-label="titleOf(plan)">
        <g
          v-for="(item, i) in bar.bars"
          :key="i"
          class="qrc-bar"
          :class="{ 'is-min': item.min }"
          :data-i="i"
          @mousemove="show(item.tooltip, $event.clientX, $event.clientY)"
          @mouseleave="clear"
        >
          <text class="qrc-dlabel" :x="bar.left - 10" :y="item.center" dominant-baseline="central" text-anchor="end">
            {{ item.name }}
          </text>
          <path :d="item.d" :fill="seriesColor(0)" />
          <text class="qrc-vlabel" :x="item.labelX" :y="item.center" dominant-baseline="central">{{ item.text }}</text>
          <rect x="0" :y="item.top" :width="bar.W" :height="bar.row" fill="transparent" />
        </g>
        <line class="qrc-base" :x1="bar.left" :x2="bar.left" y1="4" :y2="bar.H - 6" />
      </svg>
    </div>
    <Teleport to="body">
      <div v-if="tooltip" ref="tipElement" class="qrc-tip" style="display: block" role="tooltip" :style="coords">
        <b>{{ tooltip.title }}</b>
        <div v-for="(entry, i) in tooltip.values" :key="i">
          <i v-if="entry.color" :style="{ background: entry.color }"></i>{{ entry.label }}<span>{{ entry.text }}</span>
        </div>
      </div>
    </Teleport>
  </div>
</template>
