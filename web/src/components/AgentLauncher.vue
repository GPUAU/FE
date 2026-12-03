<script setup>
// 머리글 '에이전트' 버튼과 오른쪽 대화 패널 (기존 agent-launcher.js).
// 대화 상태는 stores/copilot.js 에 있어 Copilot 화면과 패널이 같은 대화를 이어 간다.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import CopilotPanel from './copilot/CopilotPanel.vue';
import { copilot } from '../stores/copilot.js';

const route = useRoute();
const open = ref(false);
const launcher = ref(null), mini = ref(null), resizer = ref(null), panel = ref(null);
const onAgent = computed(() => route.path.split('/')[1] === 'agent');
const resize = ref({ min: 320, max: 800, now: 380 });
let drag = null;

const limits = () => ({ min: 320, max: Math.max(380, Math.min(800, window.innerWidth - 400)) });
function updateResizeState() {
  const { min, max } = limits();
  resize.value = { min, max, now: Math.round(mini.value?.getBoundingClientRect().width || 380) };
}
function setWidth(width) {
  const { min, max } = limits();
  document.body.style.setProperty('--agent-panel-width', `${Math.round(Math.max(min, Math.min(max, width)))}px`);
  updateResizeState();
  window.dispatchEvent(new Event('resize'));
}
function startResize(event) {
  if (event.button !== 0) return;
  event.preventDefault();
  drag = { id: event.pointerId, x: event.clientX, width: mini.value.getBoundingClientRect().width };
  resizer.value.setPointerCapture(event.pointerId);
  resizer.value.focus({ preventScroll: true });
  document.body.classList.add('agent-panel-resizing');
}
function moveResize(event) {
  if (drag && event.pointerId === drag.id) setWidth(drag.width + drag.x - event.clientX);
}
function stopResize() {
  if (!drag) return;
  const id = drag.id;
  drag = null;
  document.body.classList.remove('agent-panel-resizing');
  if (resizer.value?.hasPointerCapture(id)) resizer.value.releasePointerCapture(id);
}
function keyResize(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const { min, max } = limits(), width = mini.value.getBoundingClientRect().width;
  setWidth(event.key === 'Home' ? min : event.key === 'End' ? max : width + (event.key === 'ArrowLeft' ? 24 : -24));
}

async function setOpen(value, returnFocus = false) {
  if (value === open.value) return;
  if (!value) panel.value?.hideMini();
  open.value = value;
  document.body.classList.toggle('agent-mini-open', value);
  if (value) {
    await nextTick();
    updateResizeState();
    panel.value?.showMini();
  } else {
    stopResize();
    if (returnFocus) launcher.value?.focus({ preventScroll: true });
  }
  window.dispatchEvent(new Event('resize'));
}

const onKey = event => {
  if (event.key === 'Escape' && !event.isComposing && open.value
    && (mini.value?.contains(document.activeElement) || document.activeElement === launcher.value)) {
    event.preventDefault();
    setOpen(false, true);
  }
};
const onWindowResize = () => {
  if (window.innerWidth > 760 && document.body.style.getPropertyValue('--agent-panel-width')) {
    const { min, max } = limits(), width = parseFloat(document.body.style.getPropertyValue('--agent-panel-width'));
    document.body.style.setProperty('--agent-panel-width', `${Math.max(min, Math.min(max, width))}px`);
  }
  if (open.value) updateResizeState();
  syncHeaderHeight();
};
function syncHeaderHeight() {
  const header = document.querySelector('.gnb');
  const top = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
  document.documentElement.style.setProperty('--agent-panel-top', `${top}px`);
}
let observer;
onMounted(() => {
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onWindowResize);
  window.addEventListener('scroll', syncHeaderHeight, { passive: true });
  const header = document.querySelector('.gnb');
  if (header && 'ResizeObserver' in window) { observer = new ResizeObserver(syncHeaderHeight); observer.observe(header); }
  syncHeaderHeight();
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', onWindowResize);
  window.removeEventListener('scroll', syncHeaderHeight);
  observer?.disconnect();
});
watch(onAgent, value => {
  if (value) setOpen(false);
  document.body.classList.toggle('has-agent-launcher', !value);
}, { immediate: true });
</script>

<template>
  <button v-show="!onAgent" id="agentLauncher" ref="launcher" type="button" :aria-label="open ? '에이전트 패널 접기' : '에이전트 패널 열기'"
    :aria-expanded="String(open)" aria-controls="agentMiniWindow" aria-haspopup="dialog" @click="setOpen(!open)">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg><span>에이전트</span>
  </button>
  <Teleport to="body">
    <section v-show="open" id="agentMiniWindow" ref="mini" role="dialog" aria-modal="false" aria-labelledby="agentMiniTitle">
      <div ref="resizer" class="agent-panel-resizer" role="separator" aria-label="대화창 너비 조절" aria-orientation="vertical" aria-controls="agentMiniWindow" tabindex="0" title="드래그하여 대화창 너비 조절"
        :aria-valuemin="resize.min" :aria-valuemax="resize.max" :aria-valuenow="resize.now"
        @pointerdown="startResize" @pointermove="moveResize" @pointerup="stopResize" @pointercancel="stopResize" @lostpointercapture="stopResize" @keydown="keyResize"></div>
      <header class="agent-mini-header">
        <h2 id="agentMiniTitle">GPU AI 에이전트</h2>
        <button v-if="!onAgent" id="agentReset" type="button" class="btn" :disabled="!copilot.messages.length || copilot.busy" @click="panel?.reset()">새 대화</button>
      </header>
      <div class="agent-mini-body copilot-layout">
        <CopilotPanel v-if="open && !onAgent" ref="panel" />
      </div>
    </section>
  </Teleport>
</template>
