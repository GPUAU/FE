<script setup>
import { computed } from 'vue';
import { STEP_TITLES } from '../../lib/invoice.js';
import { reviewSteps, summaryTone } from '../../lib/invoice-report.js';
const props = defineProps({ session: { type: Object, required: true } });
const rows = computed(() => reviewSteps(props.session));
const humanCount = computed(() => rows.value.reduce((total, row) => total + row.people.length, 0));
const levels = { high: '재검토', mid: '확인 필요', note: '참고' };
const kinds = { answer: '답변', edit: '수정', confirm: '확인', reason: '진행 사유' };
</script>

<template>
  <section v-if="rows.length || session.summary?.length" class="ca-review-log" aria-labelledby="caReviewLogTitle">
    <div class="ca-log-head"><h4 id="caReviewLogTitle">에이전트 검토 기록</h4><p>단계별 결론과 근거 · 에이전트가 정한 값과 담당자가 확인·수정한 값을 나눠 적었습니다.<template v-if="humanCount"> 담당자 기록 {{ humanCount }}건.</template></p></div>
    <ol v-if="rows.length" class="ca-log-steps">
      <li v-for="(row, i) in rows" :key="row.step.key" class="ca-log-step" :data-level="row.level">
        <details :class="{ 'is-empty': !row.agent.length && !row.people.length }">
          <summary>
            <span class="ca-log-no">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="ca-log-title"><b>{{ row.step.title || STEP_TITLES[row.step.key] || row.step.key }}</b><span>{{ row.step.summary || (row.step.status === 'ERROR' ? '중단됨' : '완료') }}</span></span>
            <span class="ca-log-badges">
              <span v-if="row.level" class="ca-log-level" :data-level="row.level">{{ levels[row.level] }}</span>
              <span v-if="row.edits" class="ca-log-human" data-kind="edit">담당자 수정 {{ row.edits }}</span>
              <span v-if="row.people.length > row.edits" class="ca-log-human">담당자 확인 {{ row.people.length - row.edits }}</span>
            </span>
          </summary>
          <div v-if="row.agent.length || row.people.length" class="ca-log-body">
            <div v-if="row.agent.length" class="ca-log-col"><p class="ca-log-who">에이전트</p><ul><li v-for="(entry, index) in row.agent" :key="index" :data-tone="entry.warn ? 'warn' : null"><em>{{ entry.label }}</em><span>{{ entry.text }}</span></li></ul></div>
            <div v-if="row.people.length" class="ca-log-col" data-who="human">
              <p class="ca-log-who">담당자</p><ul>
                <li v-for="(entry, index) in row.people" :key="index" :data-kind="entry.kind"><em>{{ kinds[entry.kind] }}</em>
                  <span v-if="entry.kind === 'edit'">{{ entry.label }} <s>{{ entry.original }}</s> → <b>{{ entry.fixed }}</b></span><span v-else>{{ entry.text }}</span>
                </li>
              </ul>
            </div>
          </div>
        </details>
      </li>
    </ol>
    <details v-if="session.summary?.length" class="ca-summary">
      <summary>에이전트 판단 요약 <small>{{ session.summary.length }}줄</small></summary>
      <ul class="ca-summary-list"><li v-for="(line, i) in session.summary" :key="i" :data-tone="summaryTone(line, session) || null">{{ line }}</li></ul>
    </details>
  </section>
</template>
