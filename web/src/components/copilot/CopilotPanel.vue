<script setup>
// 대화 영역 (기존 index-erd.html #v-agent .feedwrap + spring-copilot.js + agent-launcher.js 입력창 처리)
import { nextTick, onMounted, ref, toRef, watch } from 'vue';
import AnswerMarkdown from './AnswerMarkdown.js';
import AnswerSources from './AnswerSources.vue';
import ResultChart from './ResultChart.vue';
import { askCopilot, copilot, resetConversation } from '../../stores/copilot.js';

const props = defineProps({ withReset: { type: Boolean, default: false }, scrollFeed: { type: Boolean, default: true } });
const feed = ref(null), input = ref(null);
const question = toRef(copilot, 'draft');
const intents = [
  ['B300 온디맨드 가격 범위와 출처 알려줘', 'bar-chart-line', '시장 가격 확인', 'B300 가격 범위와 출처'],
  ['미국 H100 온디맨드 최저가 사업자는?', 'sliders', '사업자·지역 비교', '미국 H100 최저가 사업자'],
  ['지난 일주일 B200 가격 변동 알려줘', 'clock-history', '가격 변동', '지난 일주일 B200'],
  ['H100 1년 약정은 온디맨드보다 얼마나 싸?', 'calculator', '약정 할인', 'H100 1년 약정 대비'],
];

function resizeInput() {
  const el = input.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(120, Math.max(40, el.scrollHeight))}px`;
}
function submit() {
  if (copilot.busy || !question.value.trim()) return;
  const text = question.value;
  question.value = '';
  askCopilot(text);
}
function onKey(event) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submit();
  }
}
function reset() {
  resetConversation();
  input.value?.focus({ preventScroll: true });
}
const scrollToEnd = () => { if (props.scrollFeed && feed.value) feed.value.scrollTop = feed.value.scrollHeight; };
watch(() => { const last = copilot.messages.at(-1); return [copilot.messages.length, last?.text, last?.progress, last?.error, last?.result]; }, () => nextTick(scrollToEnd));
watch(question, resizeInput, { flush: 'post' });
watch(() => copilot.busy, (busy, wasBusy) => {
  if (wasBusy && !busy && !props.scrollFeed && feed.value?.getClientRects().length) {
    feed.value.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }
}, { flush: 'post' });
onMounted(resizeInput);
function showMini() {
  feed.value.scrollTop = copilot.miniScrollTop ?? feed.value.scrollHeight;
  resizeInput();
  input.value.focus({ preventScroll: true });
}
function hideMini() {
  copilot.miniScrollTop = feed.value.scrollTop;
}
defineExpose({ showMini, hideMini, reset });
</script>

<template>
  <div class="panel feedwrap">
    <div class="chat-panel-head">
      <span class="copilot-brand-icon" aria-hidden="true"><span class="bi-icon" style="--bi:url(/static/icons/chat-square-text.svg)"></span></span>
      <div><b>Pricing Copilot</b></div>
      <button v-if="withReset" id="agentReset" type="button" class="btn" :disabled="copilot.busy || !copilot.history.length" @click="reset">새 대화</button>
    </div>
    <div id="feed" ref="feed" class="feed">
      <div v-if="!copilot.messages.length" id="agentWelcome" class="agent-welcome">
        <span class="agent-welcome-mark" aria-hidden="true"><img src="/static/img/skt-logo.png" alt="" width="640" height="252" draggable="false"></span>
        <p class="eyebrow">수집 가격 질의</p>
        <h2>GPU 가격, 무엇이 궁금하세요?<span class="agent-title-wing" aria-hidden="true"><img class="wing-l" src="/static/img/skt-logo.png" alt="" width="640" height="252" draggable="false"><img class="wing-r" src="/static/img/skt-logo.png" alt="" width="640" height="252" draggable="false"></span></h2>
        <p>GPU 모델과 궁금한 내용을 입력해 주세요.</p>
        <div class="intent-grid">
          <button v-for="[ask, icon, title, hint] in intents" :key="ask" type="button" :data-welcome-ask="ask" :disabled="copilot.busy" @click="askCopilot(ask)">
            <span class="intent-symbol"><span class="bi-icon" :style="`--bi:url(/static/icons/${icon}.svg)`" aria-hidden="true"></span></span>
            <span><b>{{ title }}</b><small>{{ hint }}</small></span><i>→</i>
          </button>
        </div>
      </div>
      <template v-for="message in copilot.messages" :key="message.id">
        <div v-if="message.role === 'user'" class="msg-u">{{ message.text }}</div>
        <div v-else-if="message.error" class="msg-a" aria-live="polite">{{ message.error }}</div>
        <div v-else class="msg-a" aria-live="polite">
          <div class="hd"><span class="route">AI 분석</span></div>
          <div class="md">
            <p v-if="message.progress" class="muted">{{ message.progress }}</p>
            <p v-if="message.expired" class="muted">이전 대화가 만료돼 새 대화로 답했습니다. 앞의 조건이 필요하면 다시 적어 주세요.</p>
            <AnswerMarkdown :text="message.text" />
            <ResultChart v-if="message.result" :result="message.result" :answer-text="message.text" />
            <AnswerSources :metadata="message.metadata" />
          </div>
        </div>
      </template>
    </div>
    <form id="askForm" class="askbar" :class="{ 'has-question': question.trim() }" @submit.prevent="submit">
      <label for="askIn" class="sr">Copilot에게 질문</label>
      <textarea id="askIn" ref="input" v-model="question" rows="1" maxlength="500" placeholder="질문을 입력하세요 (Enter 전송)" @keydown="onKey"></textarea>
      <button class="btn primary" type="submit" aria-label="질문 전송" title="질문 전송" :disabled="copilot.busy">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21 3-6.5 18-4-7.5L3 9.5 21 3Z" /><path d="M10.5 13.5 21 3" /></svg>
      </button>
    </form>
    <div class="composer-note"><span>Enter로 질문 · Shift+Enter로 줄바꿈</span><span id="agentSessionStatus" role="status">{{ copilot.status }}</span></div>
  </div>
</template>
