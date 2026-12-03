<script setup>
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue';
import { chartCard, titleOf } from '../../lib/query-result-chart.js';
import ResultChartGraphic from './ResultChartGraphic.vue';
import ResultChartTable from './ResultChartTable.vue';

const props = defineProps({ result: { type: Object, default: null }, answerText: { type: String, default: '' } });
const card = computed(() => chartCard(props.result, props.answerText));
const canToggle = computed(() => ['line', 'bar'].includes(card.value?.compact.type));
const dialogTitle = useId();
const opener = ref(null);
const closeButton = ref(null);
const summary = ref(null);
const showTable = ref(false);
const wide = ref(false);
function close() {
  wide.value = false;
  nextTick(() => opener.value?.focus());
}
function keyboard(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    close();
  }
  if (event.key === 'Tab' && !event.shiftKey && document.activeElement === summary.value) {
    event.preventDefault();
    closeButton.value?.focus();
  }
  if (event.key === 'Tab' && event.shiftKey && document.activeElement === closeButton.value) {
    event.preventDefault();
    summary.value?.focus();
  }
}
watch(wide, async (open) => {
  if (!open) {
    document.removeEventListener('keydown', keyboard);
    return;
  }
  document.addEventListener('keydown', keyboard);
  await nextTick();
  closeButton.value?.focus();
});
watch(
  () => props.result,
  () => {
    showTable.value = false;
    wide.value = false;
  },
);
onUnmounted(() => document.removeEventListener('keydown', keyboard));
</script>
<template>
  <div v-if="card" class="qrc">
    <div class="qrc-top">
      <div>
        <div class="qrc-title">{{ card.title }}</div>
        <div class="qrc-sub">{{ card.subtitle }}</div>
      </div>
      <div class="qrc-btns">
        <button v-if="canToggle" type="button" data-qrc-table :aria-pressed="showTable" @click="showTable = !showTable">
          {{ showTable ? '그래프' : '표' }}
        </button>
        <button ref="opener" type="button" data-qrc-big @click="wide = true">크게</button>
      </div>
    </div>
    <ResultChartGraphic v-if="canToggle && !showTable" :plan="card.compact" :rows="card.records.rows" compact />
    <div v-else class="qrc-tbl">
      <ResultChartTable :records="card.records" :summary="card.compact.type === 'summary' ? card.compact : null" />
    </div>
    <p v-if="card.compact.why" class="qrc-why">{{ card.compact.why }}</p>
    <Teleport to="body">
      <div
        v-if="wide"
        class="qrc-modal on"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="dialogTitle"
        @click.self="close"
      >
        <div class="qrc-box">
          <header>
            <b :id="dialogTitle">{{ card.wide.type === 'table' ? card.title : titleOf(card.wide) }}</b
            ><button ref="closeButton" type="button" data-qrc-close @click="close">닫기</button>
          </header>
          <div class="qrc-modal-body">
            <ResultChartGraphic
              v-if="['line', 'bar'].includes(card.wide.type)"
              :plan="card.wide"
              :rows="card.records.rows"
            />
            <details :open="card.wide.type === 'table'">
              <summary ref="summary">표로 보기 · {{ card.records.rows.length }}행</summary>
              <ResultChartTable :records="card.records" />
            </details>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
