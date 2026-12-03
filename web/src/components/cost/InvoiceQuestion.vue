<script setup>
import { computed, ref, watch } from 'vue';
import InvoiceReview from './InvoiceReview.vue';
import InvoiceField from './InvoiceField.vue';
import { STEP_ORDER, STEP_TITLES, BACK, backTarget, hiddenFields } from '../../lib/invoice.js';
const props = defineProps({ session: Object, error: String });
const emit = defineEmits(['answer']);
const question = computed(() => props.session.question);
const chosen = ref(undefined);
const values = ref({});
watch(
  question,
  (q) => {
    chosen.value = q.fields.length ? q.options?.[0]?.value : undefined;
    values.value = Object.fromEntries(
      q.fields.map((f) => [f.name, f.value ?? (f.name.startsWith('finding:') && f.meta?.kind === 'note' ? 'ack' : '')]),
    );
  },
  { immediate: true },
);
const review = computed(
  () =>
    question.value.step === 'REVIEW' && question.value.fields.some((f) => f.meta?.kind || f.meta?.group === 'report'),
);
const blocked = computed(() => new Set(hiddenFields(question.value.fields, values.value, chosen.value)));
const table = computed(
  () => question.value.step === 'ASSUMPTIONS' && !question.value.options.length && question.value.fields.length >= 4,
);
const fix = computed(() => (props.session.fix_context || []).filter((x) => x.step === question.value.step));
const backLabel = computed(() => {
  const key = backTarget(props.session, question.value.step);
  return key
    ? "← '" + (props.session.board?.find((b) => b.key === key)?.title || STEP_TITLES[key] || key) + "' 단계로 돌아가기"
    : '';
});
function answer(choice = chosen.value) {
  const response = {};
  for (const f of question.value.fields) {
    const value = values.value[f.name];
    if (blocked.value.has(f.name) || value === '' || value == null) continue;
    if (f.name.startsWith('reason:') && values.value[f.name.replace('reason:', 'finding:')] !== 'proceed') continue;
    if (
      f.name.startsWith('reason_text:') &&
      (values.value[f.name.replace('reason_text:', 'finding:')] !== 'proceed' ||
        values.value[f.name.replace('reason_text:', 'reason:')] !== 'other')
    )
      continue;
    response[f.name] = f.type === 'number' ? Number(value) : value;
  }
  emit('answer', { question_id: question.value.id, choice: choice ?? null, values: response });
}
const back = () => emit('answer', { question_id: question.value.id, choice: BACK, values: {} });
</script>
<template>
  <InvoiceReview
    v-if="review"
    :question="question"
    :session="session"
    :values="values"
    :back-label="backLabel"
    @update="(k, v) => (values[k] = v)"
    @answer="answer()"
    @back="back"
    ><div class="ca-error" role="alert">{{ error }}</div></InvoiceReview
  >
  <form
    v-else
    class="ca-card ca-question"
    :aria-label="question.title"
    :data-qid="question.id"
    @submit.prevent="answer()"
  >
    <p class="ca-step-label">
      STEP {{ STEP_ORDER.indexOf(question.step) + 1 }} ·
      {{ session.board?.find((b) => b.key === question.step)?.title }} · 담당자 확인
    </p>
    <div v-if="fix.length" class="ca-fixctx" role="note">
      <p class="ca-fixctx-k">승인 검토에서 고치러 왔어요</p>
      <ol>
        <li v-for="(item, i) in fix" :key="i">
          <b>{{ item.message }}</b
          ><span>→ {{ item.todo }}</span>
        </li>
      </ol>
      <small>고친 뒤 계속하면 다시 승인 검토로 돌아가요.</small>
    </div>
    <h3>{{ question.title }}</h3>
    <p class="ca-desc">{{ question.text }}</p>
    <div v-if="question.options.length && question.fields.length" class="ca-opts" role="radiogroup">
      <button
        v-for="o in question.options"
        :key="o.value"
        type="button"
        class="ca-opt"
        role="radio"
        :aria-pressed="chosen === o.value"
        :aria-checked="chosen === o.value"
        @click="chosen = o.value"
      >
        <b>{{ o.label }}</b
        ><small v-if="o.description">{{ o.description }}</small>
      </button>
    </div>
    <div v-else-if="question.options.length" class="ca-actions">
      <button
        v-for="(o, i) in question.options"
        :key="o.value"
        type="button"
        class="ca-btn"
        :class="i === 0 ? 'ca-btn-primary' : 'ca-btn-ghost'"
        @click="answer(o.value)"
      >
        <span>{{ o.label }}</span
        ><small v-if="o.description">{{ o.description }}</small>
      </button>
    </div>
    <div v-if="question.fields.length" :class="table ? 'ca-ftable' : 'ca-fields'"
      :role="table ? 'group' : undefined" :aria-label="table ? question.title : undefined">
      <div v-if="table" class="ca-ftable-head" aria-hidden="true">
        <span>항목</span><span>값</span><span>근거 문서</span><span>교차 확인</span>
      </div>
      <template v-for="f in question.fields" :key="f.name"
        ><InvoiceField
          v-if="!blocked.has(f.name)"
          v-model="values[f.name]"
          :field="f"
          :currency="values.acquisition_currency"
          :table="table"
      /></template>
    </div>
    <div v-if="backLabel || question.fields.length" class="ca-actions">
      <button v-if="backLabel" type="button" class="ca-btn ca-btn-text ca-back" @click="back">{{ backLabel }}</button
      ><button v-if="question.fields.length" type="submit" class="ca-btn ca-btn-primary" data-submit>
        {{ question.submit_label }}
      </button>
    </div>
    <div class="ca-error" role="alert">{{ error }}</div>
  </form>
</template>
