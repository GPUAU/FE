<script setup>
// '최근 가격 수집 · KST' 카드 (기존 comparison-v02.js cpCollectionCard)
import { computed } from 'vue';

const props = defineProps({ rows: { type: Array, default: () => [] } });
const collected = computed(() => {
  let latest = -Infinity;
  for (const row of props.rows) {
    const timestamp = Date.parse(row.collected_at);
    if (timestamp > latest) latest = timestamp;
  }
  return Number.isFinite(latest) ? new Date(latest) : null;
});
const date = computed(() => collected.value ? collected.value.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) : '미확보');
const time = computed(() => collected.value ? collected.value.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '');
</script>

<template>
  <div class="cp-freshness"><span>최근 가격 수집 · KST</span><strong>{{ date }}</strong><small v-if="time">{{ time }}</small></div>
</template>
