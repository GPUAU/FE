<script setup>
// 가격 이력 그래프 도구줄 (기간 단추·확대/축소·범례). 단추 상태는 history-zoom 플러그인이 직접 바꾼다.
defineProps({ legend: { type: String, default: '' } });
</script>

<template>
  <div id="rwHistoryTools" class="history-chart-tools">
    <div><span class="history-gesture">마우스를 올려 가격 확인 · 휠로 확대·축소 · 드래그로 이동</span><span id="rwHistoryZoomStatus" role="status"></span></div>
    <div class="history-chart-actions">
      <button type="button" data-history-days="30">30일</button><button type="button" data-history-days="90">90일</button><button type="button" data-history-days="0">전체</button>
      <span class="history-tool-divider"></span>
      <button id="rwHistoryZoomIn" type="button" aria-label="기간 확대" disabled>＋</button><button id="rwHistoryZoomOut" type="button" aria-label="기간 축소" disabled>−</button><button id="rwHistoryZoomReset" type="button" disabled>초기화</button>
      <div v-if="legend" id="rwHistoryLegend" role="group" aria-label="가격 그래프 범례" style="display:flex;flex-wrap:wrap;gap:8px 12px;padding:16px 0"><span class="history-line-key"><i aria-hidden="true"></i>일별 중앙값</span><span class="history-series-context">{{ legend }}</span></div>
    </div>
  </div>
</template>
