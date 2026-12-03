<script setup>
// 머리글 환율 버튼과 상세 패널 (기존 fx-header.js + requirements-v02.js paintFx)
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import InterestRatesDialog from './InterestRatesDialog.vue';
import { appliedRate, headerSummary, positiveNumber } from '../lib/fx.js';
import { fxState, loadFx, setManualFx } from '../stores/fx.js';

const host = ref(null), button = ref(null), panel = ref(null), closeButton = ref(null), input = ref(null);
const open = ref(false), ratesOpen = ref(false);
const panelStyle = ref({});
const draft = ref('');
const note = ref('');
const route = useRoute();

const summary = computed(() => headerSummary(fxState.fx, fxState.manual, fxState.loading));
const applied = computed(() => appliedRate(fxState.fx, fxState.manual));
const fx = computed(() => fxState.fx);
const sourceName = computed(() => {
  const source = fx.value?.rate?.source_name;
  return source && /koreaexim/i.test(source) ? '한국수출입은행' : source || '출처 미제공';
});
const status = computed(() => applied.value.manual ? '사용자 가정' : fxState.loading ? '조회 중' : fx.value?.status === 'failed' ? '조회 실패' : !fx.value?.rate ? '미확보' : fx.value.stale ? '오래된 공시' : '자동 환율');
const current = computed(() => applied.value.rate !== null
  ? `1 USD = ${applied.value.rate.toLocaleString('ko-KR', { maximumFractionDigits: 6 })} KRW`
  : fxState.loading ? '환율 조회 중…' : fx.value?.status === 'failed' ? '환율 조회 실패' : '환율 미확보');
const dateLine = computed(() => {
  const date = applied.value.manual ? '사용자 입력 · 공시 기준일 없음' : fx.value?.rate ? `공시 기준일 ${fx.value.rate.reference_date}` : '조회 출처 · 한국수출입은행';
  return date + (!applied.value.manual && fx.value?.rate ? ' · ' + sourceName.value : '');
});
const warnings = computed(() => [
  ...(fx.value?.stale ? ['환율 기준일이 4일을 초과했습니다. 오래된 환율로 환산 중입니다.'] : []),
  ...(fx.value?.warnings || []),
]);
const collectedAt = computed(() => {
  const value = fx.value?.rate?.collected_at;
  if (!value || !Number.isFinite(Date.parse(value))) return '수집 시각 미제공';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) + ' KST';
});

function position() {
  if (!open.value || !button.value || !panel.value) return;
  const rect = button.value.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const right = Math.max(12, Math.min(width - panel.value.offsetWidth - 12, width - rect.right));
  panelStyle.value = { right: right + 'px', '--fx-panel-top': Math.round(rect.bottom + 10) + 'px' };
}
async function toggle() {
  if (open.value) { close(); return; }
  open.value = true;
  await nextTick();
  position();
  closeButton.value?.focus({ preventScroll: true });
}
function close(returnFocus = false) {
  if (!open.value) return;
  open.value = false;
  ratesOpen.value = false;
  if (returnFocus) button.value?.focus({ preventScroll: true });
}
function applyManual() {
  const value = positiveNumber(draft.value);
  if (value === null) { note.value = '0보다 큰 유효한 환율을 입력하세요.'; return; }
  note.value = '';
  setManualFx(value);
  input.value?.focus({ preventScroll: true });
}
function resetManual() {
  setManualFx(null);
  draft.value = '';
  note.value = '';
}
const onPointer = event => {
  if (open.value && !ratesOpen.value && !host.value?.contains(event.target) && !panel.value?.contains(event.target)) close();
};
const onKey = event => {
  if (event.key === 'Escape' && !event.isComposing && open.value
    && (panel.value?.contains(document.activeElement) || host.value?.contains(document.activeElement))) {
    event.preventDefault();
    close(true);
  }
};
onMounted(() => {
  loadFx();
  document.addEventListener('pointerdown', onPointer);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', position);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointer);
  document.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', position);
});
watch(() => route.fullPath, () => close());
</script>

<template>
  <div id="headerFx" ref="host">
    <button id="headerFxButton" ref="button" type="button" aria-haspopup="dialog" :aria-expanded="String(open)" aria-controls="headerFxPanel"
      :data-state="summary.tone" :title="summary.description" :aria-label="summary.description" @click="toggle">
      <span class="header-fx-pair">USD/KRW</span>
      <strong class="header-fx-value">{{ summary.value }}</strong>
      <span v-if="summary.status && summary.status !== summary.value" class="header-fx-state">{{ summary.status }}</span>
      <span class="header-fx-chevron" aria-hidden="true">⌄</span>
    </button>
  </div>
  <Teleport to="body">
    <section v-show="open" id="headerFxPanel" ref="panel" role="dialog" aria-modal="false" aria-labelledby="headerFxTitle" :style="panelStyle">
      <div class="header-fx-heading">
        <h2 id="headerFxTitle">환율 정보</h2>
        <button ref="closeButton" type="button" aria-label="환율 상세 닫기" @click="close(true)">×</button>
      </div>
      <section id="v02Fx" class="v02-fx" aria-label="USD 원화 환율 정보" :aria-busy="String(fxState.loading)">
        <div class="fx-display-head">
          <div class="fx-display-title">
            <span>USD → KRW</span>
            <span class="fx-state" :class="applied.manual ? 'is-manual' : fx?.stale || fx?.status === 'failed' ? 'is-warning' : ''">{{ status }}</span>
            <h2 id="fxSummaryCurrent">{{ current }}</h2>
            <p id="fxSummaryDate">{{ dateLine }}</p>
          </div>
          <button type="button" class="mv-btn" id="v02FxRefresh" :disabled="fxState.loading" @click="loadFx(true)">{{ fxState.loading ? '조회 중…' : '환율 다시 조회' }}</button>
        </div>
        <div id="fxDisplayStatus" class="fx-display-status" role="status" aria-live="polite">
          <template v-if="fxState.loading">저장된 최신 환율을 확인하고 있습니다.</template>
          <template v-else-if="fx?.reason">{{ fx.reason }}</template>
          <template v-if="applied.manual"> 사용자 입력값으로 환산 중입니다. 자동 환율과 원본 가격은 변경하지 않습니다.</template>
          <p v-for="warning in warnings" :key="warning" class="fx-warning">{{ warning }}</p>
        </div>
        <details class="fx-display-details">
          <summary>환율 출처 · 사용자 환율 입력</summary>
          <div class="fx-display-body">
            <div class="fx-provenance">
              <h3>자동 환율 정보</h3>
              <template v-if="fx?.rate">
                <p><b>1 USD = {{ Number(fx.rate.rate).toLocaleString('ko-KR', { maximumFractionDigits: 6 }) }} KRW</b></p>
                <p>공시 기준일 {{ fx.rate.reference_date }} · {{ sourceName }}</p>
                <p>수집 {{ collectedAt }}</p>
                <a v-if="fx.rate.source_url" :href="fx.rate.source_url" target="_blank" rel="noopener noreferrer">환율 출처 보기 ↗</a>
                <p v-else>출처 링크 미제공</p>
              </template>
              <p v-else>{{ fx?.status === 'failed' ? '자동 환율 조회 실패' : '자동 환율 미확보' }}</p>
              <p>원화는 표시 환율로 재계산한 참고값이며, 과거 관측 당시의 원화 가격이 아닙니다. 차트와 CSV의 가격 기준은 USD입니다.</p>
              <button id="v02Interest" type="button" class="mv-btn" aria-haspopup="dialog" @click="ratesOpen = true">금리 자료 보기</button>
            </div>
            <form id="v02FxForm" @submit.prevent="applyManual">
              <label for="v02FxInput">사용자 환율 <span>KRW / USD</span></label>
              <input id="v02FxInput" ref="input" v-model="draft" type="number" min="0.000001" step="any" inputmode="decimal" required placeholder="예: 1400 (가정값)" aria-describedby="v02FxNote">
              <div class="fx-form-actions">
                <button class="mv-btn" type="submit">적용</button>
                <button class="mv-btn" type="button" id="v02FxReset" @click="resetManual">자동 환율로 복귀</button>
              </div>
              <small id="v02FxNote" role="status">{{ note }}</small>
            </form>
          </div>
        </details>
      </section>
    </section>
    <InterestRatesDialog :open="ratesOpen" @close="ratesOpen = false" />
  </Teleport>
</template>
