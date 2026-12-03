<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  invoice,
  answerInvoice,
  beginInvoice,
  nextEvent,
  resetInvoice,
  setInvoiceMounted,
  togglePlayback,
} from '../../stores/invoice.js';
import { reportBasis } from '../../lib/report-sensitivity.js';
import { marketCatalog } from '../../lib/market-data.js';
import { saveCostReport } from '../../stores/cost-report.js';
import {
  KIND_ICON,
  KIND_LABEL,
  MAPPER_LABEL,
  STEP_TITLES,
  WAIT_HINTS,
  fmtElapsed,
  isIssue,
  resetLabel,
} from '../../lib/invoice.js';
import InvoiceUpload from './InvoiceUpload.vue';
import InvoiceProgress from './InvoiceProgress.vue';
import InvoiceQuestion from './InvoiceQuestion.vue';
import InvoiceSheet from './InvoiceSheet.vue';
import InvoiceResult from './InvoiceResult.vue';
import InvoiceSummary from './InvoiceSummary.vue';

const router = useRouter();
const s = computed(() => invoice.display || invoice.session);
const busy = computed(() => invoice.waiting || invoice.replaying);
const models = shallowRef([]);
const chips = computed(() => {
  const { assumptions: a, draft: d, goal } = s.value;
  const goalModel = models.value.find(model => String(model.id) === String(goal?.model_id));
  const gpu = a?.model_name ? a.model_name + ' · ' + a.gpu_count + '장'
    : goalModel ? goalModel.name + (goal.gpu_count ? ' · ' + goal.gpu_count + '장' : '') : 'GPU 미정';
  return [
    gpu,
    MAPPER_LABEL[d?.mapper] || d?.mapper,
    goal?.terms_years?.length ? goal.terms_years.join('·') + '년 계약가' : '',
  ].filter(Boolean);
});
const clock = ref(Date.now());
const elapsed = computed(() => {
  const ms = invoice.elapsed + (invoice.since ? Math.max(0, clock.value - invoice.since) : 0);
  return ms < 500 && !invoice.since ? '' : (invoice.since ? '작업 ' : '에이전트 작업 ') + fmtElapsed(ms);
});
const hint = computed(() => {
  if (!invoice.waiting) return '';
  const hints = WAIT_HINTS[s.value?.step] || ['처리하는 중'];
  const index = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 0
    : Math.floor(Math.max(0, clock.value - invoice.since) / 1800) % hints.length;
  return invoice.serverHint || hints[index];
});
const heading = ref(null);
const workspace = ref(null);
const list = ref(null);
const enteredSession = shallowRef(null);
const hintChanged = ref(false);
let timer;
watch(() => invoice.session, session => { enteredSession.value = session; });
watch(hint, (current, previous) => {
  hintChanged.value = invoice.waiting && !!previous && current !== previous;
});
watch(
  () => invoice.waiting,
  (waiting) => {
    clearInterval(timer);
    if (waiting) {
      enteredSession.value = null;
      hintChanged.value = false;
      clock.value = Date.now();
      timer = setInterval(() => {
        clock.value = Date.now();
      }, 500);
    }
  },
  { immediate: true },
);
watch(
  () => invoice.feed.length,
  async (length) => {
    await nextTick();
    if (list.value && length && !invoice.feed.slice(0, -1).some(isIssue)) {
      const last = list.value.lastElementChild;
      list.value.scrollTop =
        isIssue(invoice.feed.at(-1)) && last ? last.offsetTop - list.value.offsetTop : list.value.scrollHeight;
    }
  },
);
watch(
  () => invoice.replaying,
  async (now, previous) => {
    if (!now && previous) {
      await nextTick();
      const title = heading.value?.querySelector('h3');
      title?.setAttribute('tabindex', '-1');
      title?.focus({ preventScroll: true });
    }
  },
);
onMounted(() => {
  setInvoiceMounted(true);
  watch(() => !s.value?.assumptions?.model_name && s.value?.goal?.model_id, async id => {
    if (!id || models.value.length) return;
    try { models.value = (await marketCatalog()).models; } catch { /* The invoice is usable without market data. */ }
  }, { immediate: true });
});
onUnmounted(() => {
  setInvoiceMounted(false);
  clearInterval(timer);
});
function sensitivity() {
  const basis = reportBasis(invoice.session);
  if (basis) {
    saveCostReport(basis);
    router.push('/cost/simulation');
  }
}
async function start(files) {
  beginInvoice(files);
  await nextTick();
  workspace.value?.scrollIntoView({
    block: 'start',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
</script>
<template>
  <InvoiceUpload v-if="!s" :error="invoice.error" @select="invoice.error = ''" @start="start" />
  <section v-else ref="workspace" class="ca ca-run">
    <header class="ca-runhead">
      <div>
        <p class="ca-eyebrow">원가 에이전트</p>
        <h2>{{ s.docs?.length ? '부서 문서 ' + s.docs.length + '개' : s.draft?.file_name || '청구서 분석' }}</h2>
        <div class="ca-chips">
          <span v-for="chip in chips" :key="chip">{{ chip }}</span>
        </div>
      </div>
      <button type="button" class="ca-btn ca-btn-ghost" data-ca-reset @click="resetInvoice">{{ resetLabel(s) }}</button>
    </header>
    <InvoiceProgress :session="s" :elapsed="elapsed" :busy="invoice.waiting" />
    <div class="ca-grid">
      <div ref="heading" class="ca-main" :class="{ 'ca-enter': !busy && enteredSession === s }">
        <div
          v-if="busy"
          class="ca-card ca-live"
          :class="{ 'ca-playback-paused': invoice.paused }"
          aria-live="polite"
          :aria-busy="invoice.waiting"
        >
          <div class="ca-live-head">
            <span class="ca-orb" aria-hidden="true"><i /><i /><i /></span>
            <div>
              <p class="ca-step-label">{{ invoice.replaying ? '처리 내역' : '에이전트 작업 중' }}</p>
              <h3>{{ s.board?.find((b) => b.key === s.step)?.title || '준비 중' }}</h3>
            </div>
          </div>
          <ol ref="list" class="ca-live-feed">
            <template v-if="invoice.replaying"
              ><li
                v-for="(e, i) in invoice.feed"
                :key="i"
                class="ca-live-in"
                :class="{ 'ca-live-issue': isIssue(e) }"
                :data-kind="e.kind"
                :aria-current="i === invoice.feed.length - 1 ? 'true' : null"
              >
                <i aria-hidden="true">{{ KIND_ICON[e.kind] || '·' }}</i
                ><b>{{ KIND_LABEL[e.kind] || e.kind }}</b
                ><span>{{ e.message }}</span>
              </li></template
            >
            <li v-else class="ca-live-wait">
              <i aria-hidden="true">…</i><span :key="hint" class="ca-live-hint" :class="{ 'ca-live-in': hintChanged }">{{ hint }}</span
              ><span class="ca-dots" aria-hidden="true"><b /><b /><b /></span>
            </li>
          </ol>
          <div v-if="invoice.replaying" class="ca-playback-controls">
            <span role="timer">{{ invoice.playbackStatus }}</span>
            <div>
              <button type="button" class="ca-btn ca-btn-ghost" :aria-pressed="invoice.paused" @click="togglePlayback">
                {{ invoice.paused ? '계속' : '일시정지' }}</button
              ><button type="button" class="ca-btn ca-btn-primary" @click="nextEvent">다음</button>
            </div>
          </div>
          <div class="ca-shimmer" aria-hidden="true"></div>
        </div>
        <template v-else>
          <div v-if="invoice.issues.length" class="ca-card ca-issues" role="status">
            <p class="ca-step-label">이번 단계에서 확인할 점 {{ invoice.issues.length }}개</p>
            <ol>
              <li v-for="(e, i) in invoice.issues" :key="i" :data-kind="e.kind" :style="{ '--i': i }">
                <b>{{ STEP_TITLES[e.step] || e.step }}</b
                ><span>{{ e.message }}</span>
              </li>
            </ol>
          </div>
          <template v-if="s.question"
            ><InvoiceQuestion
              :key="s.question.id"
              :session="s"
              :error="invoice.error"
              @answer="answerInvoice" /><InvoiceSheet v-if="s.question.step === 'MISSING'" :session="s"
          /></template>
          <InvoiceResult
            v-else-if="s.step === 'DONE' && s.simulation"
            :session="s"
            @reset="resetInvoice"
            @sensitivity="sensitivity"
          />
          <div v-else class="ca-card">
            <h3>에이전트가 멈췄습니다</h3>
            <p class="ca-desc">단계 표시줄에서 중단된 이유를 확인하고 {{ s.docs?.length ? '새 문서로' : '새 청구서로' }} 다시 시작하세요.</p>
            <div class="ca-actions">
              <button class="ca-btn ca-btn-primary" type="button" @click="resetInvoice">{{ resetLabel(s) }}</button>
            </div>
          </div>
          <details v-if="s.events?.length" class="ca-activity">
            <summary>
              <span>에이전트 활동 {{ s.events.length }}건</span
              ><span class="ca-last"
                >{{ KIND_LABEL[s.events.at(-1).kind] || s.events.at(-1).kind }} · {{ s.events.at(-1).message }}</span
              >
            </summary>
            <ol class="ca-timeline">
              <li v-for="(e, i) in s.events" :key="i" :data-kind="e.kind">
                <b>{{ KIND_LABEL[e.kind] || e.kind }}</b
                ><span>{{ e.message }}</span>
              </li>
            </ol>
          </details>
        </template>
      </div>
      <InvoiceSummary :session="s" />
    </div>
  </section>
</template>
