<script setup>
import { computed, ref, watch } from 'vue';
import { requestJson } from '../api/client.js';
import { kstTime } from '../lib/format.js';
import { safeSourceUrl } from '../lib/fx.js';

const props = defineProps({ open: Boolean });
const emit = defineEmits(['close']);
const dialog = ref(null), capture = ref(null), rates = ref([]), note = ref(''), state = ref('loading');
const sourceUrl = computed(() => safeSourceUrl(capture.value?.source_url));
const highlights = computed(() => ['1년', '3년', '5년']
  .map(term => rates.value.find(row => row.rate_name === '수은채 유통수익률 ' + term))
  .filter(Boolean));

function displayRate(value) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value))) return '미제공';
  return Number(value).toFixed(2) + '%';
}

watch(() => props.open, async (open, _, onCleanup) => {
  if (!open) { dialog.value?.close(); return; }
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  state.value = 'loading';
  dialog.value.showModal();
  try {
    const data = await requestJson('/api/erd/interest', { signal: controller.signal });
    if (controller.signal.aborted) return;
    if (data?.status === 'available' && data.capture && Array.isArray(data.rates)) {
      capture.value = data.capture;
      rates.value = data.rates;
      note.value = data.note;
      state.value = 'ready';
    } else state.value = 'unavailable';
  } catch (error) {
    if (!controller.signal.aborted) state.value = error.code === 'LEGACY_UNAVAILABLE' ? 'unavailable' : 'failed';
  }
});
</script>

<template>
  <dialog id="financialRates" ref="dialog" class="v02-settings v02-rates" aria-labelledby="financialRatesTitle" @close="emit('close')">
    <div class="mv">
      <div class="mv-section-head"><h2 id="financialRatesTitle">한국수출입은행 금리</h2><button id="financialRatesClose" class="mv-btn" type="button" @click="dialog.close()">닫기</button></div>
      <p v-if="state === 'loading'" role="status">조회 중…</p>
      <p v-else-if="state === 'unavailable'" role="status">금리 자료를 아직 조회할 수 없습니다.</p>
      <p v-else-if="state === 'failed'" role="alert">금리 조회에 실패했습니다. 서버 연결을 확인한 뒤 다시 시도해 주세요.</p>
      <template v-else>
        <p>기준일 {{ capture.reference_date }} · {{ rates.length }}개 항목 <a v-if="sourceUrl" :href="sourceUrl" target="_blank" rel="noopener noreferrer">API 출처 ↗</a><br>수집 시각 {{ kstTime(capture.collected_at) }} · 매일 자동 수집 미설정</p>
        <p>{{ note }} 원가 계산의 조달금리는 실제 계약 조건을 직접 입력하세요.</p>
        <div class="v02-results"><div v-for="row in highlights" :key="row.rate_name">{{ row.rate_name }}<strong>{{ displayRate(row.rate_percent) }}</strong></div></div>
        <details><summary>전체 금리 {{ rates.length }}개 보기</summary>
          <table class="mv-table"><thead><tr><th>고시 항목 원문</th><th>금리 (%)</th></tr></thead>
            <tbody><tr v-for="row in rates" :key="row.rate_name"><td>{{ row.rate_name }}</td><td>{{ Number(row.rate_percent).toFixed(2) }}</td></tr></tbody>
          </table>
        </details>
      </template>
    </div>
  </dialog>
</template>
