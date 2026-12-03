<script setup>
import { computed, ref, watch, nextTick } from 'vue';
import {
  FLAG_LABEL,
  STATUS_LABEL,
  flagResolution,
  levelOfFinding,
  progressOf,
  shortSummary,
  stepFindings,
  stepLevel,
  stepTitle,
} from '../../lib/invoice.js';
const props = defineProps({ session: { type: Object, required: true }, elapsed: String, busy: Boolean });
const progress = computed(() => progressOf(props.session));
const status = computed(() => progress.value.current?.status || 'RUNNING');
const count = computed(() => props.session.approval?.findings?.length || props.session.approval?.reasons?.length || 0);
const open = ref(null);
const selected = computed(() => props.session.board.find((b) => b.key === open.value && stepLevel(b, props.session)));
const level = computed(() => stepLevel(selected.value, props.session));
const findings = computed(() => stepFindings(props.session, open.value));
const steps = ref(null);
function closeFlag() {
  const key = open.value;
  open.value = null;
  steps.value?.querySelector(`[data-ca-flag="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
watch(
  () => props.session.step,
  async () => {
    await nextTick();
    const list = steps.value,
      current = list?.querySelector('[aria-current=step]');
    if (current && list.scrollWidth > list.clientWidth)
      list.scrollTo({
        left: current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
  },
);
</script>
<template>
  <div class="ca-progress" aria-label="진행 상황" :data-finished="progress.finished ? '' : null">
    <div class="ca-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progress.pct">
      <i :style="{ width: progress.pct + '%' }" />
    </div>
    <div class="ca-progress-top">
      <div class="ca-head">
        <span
          class="ca-head-ic"
          :data-status="progress.finished ? (count ? 'WARNING' : 'DONE') : status"
          aria-hidden="true"
        />
        <strong>{{
          progress.finished
            ? count
              ? '완료 · 확인할 점 ' + count + '개'
              : '모든 단계를 마쳤습니다'
            : progress.current?.title || '준비 중'
        }}</strong>
        <span v-if="!progress.finished" class="ca-state" :data-status="status">{{
          STATUS_LABEL[status] || '진행 중'
        }}</span>
      </div>
      <div class="ca-meta">
        <span class="ca-elapsed" :data-live="busy ? '' : null">{{ elapsed }}</span
        ><span class="ca-pct"
          >{{ progress.done }}/{{ progress.total }} 단계{{ progress.finished ? '' : ' · ' + progress.pct + '%' }}</span
        >
      </div>
    </div>
    <ol ref="steps" class="ca-steps">
      <li
        v-for="(b, i) in session.board"
        :key="b.key"
        :data-status="b.status"
        :data-level="stepLevel(b, session) || ''"
        :aria-current="b.key === session.step ? 'step' : null"
      >
        <span class="ca-line" aria-hidden="true"><i /></span>
        <span class="ca-dot" aria-hidden="true"
          ><span class="ca-ic ca-num">{{ i + 1 }}</span
          ><svg class="ca-ic ca-ic-check" viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.4" /></svg
          ><span class="ca-ic ca-ic-warn">!</span><span class="ca-ic ca-ic-err">×</span></span
        >
        <span class="ca-step-title">{{ stepTitle(b, session) }}</span>
        <span class="ca-step-sum" :title="b.summary">{{ shortSummary(b.summary) || STATUS_LABEL[b.status] }}</span>
        <span class="ca-flag-slot"
          ><button
            v-if="stepLevel(b, session)"
            type="button"
            class="ca-step-flag"
            :data-ca-flag="b.key"
            :data-level="stepLevel(b, session)"
            :aria-expanded="open === b.key"
            aria-controls="ca-flag-panel"
            @click="open = open === b.key ? null : b.key"
          >
            {{ FLAG_LABEL[stepLevel(b, session)] }}
          </button></span
        >
      </li>
    </ol>
    <div id="ca-flag-panel" class="ca-flag-panel-slot">
      <div
        v-if="selected"
        class="ca-flag-panel"
        :data-level="level"
        role="region"
        :aria-label="selected.title + ' 확인 사항'"
      >
        <div class="ca-flag-head">
          <b>{{ selected.title }}</b
          ><span class="ca-lv" :data-level="level">{{ FLAG_LABEL[level] }}</span
          ><button type="button" class="ca-flag-close" aria-label="닫기" @click="closeFlag">×</button>
        </div>
        <ul v-if="findings.length || (selected.key !== 'REVIEW' && selected.details?.length)">
          <li v-for="(detail, i) in selected.key === 'REVIEW' ? [] : selected.details" :key="'detail' + i">
            <span class="ca-lv" :data-level="level === 'high' && !findings.length ? 'high' : 'note'">에이전트 확인</span
            ><span>{{ detail }}</span>
          </li>
          <li v-for="(f, i) in findings" :key="i">
            <span class="ca-lv" :data-level="levelOfFinding(f)">{{ f.level }}</span
            ><span
              >{{ f.message }}<small v-if="f.reason">진행 사유: {{ f.reason }}</small></span
            >
          </li>
        </ul>
        <p>{{ flagResolution(selected, session, level) }}</p>
      </div>
    </div>
  </div>
</template>
