<script setup>
import { computed } from 'vue';
import { RV_ACTION_HINT, reviewRemaining, reviewSubmit, usd } from '../../lib/invoice.js';
const props = defineProps({ question: Object, session: Object, values: Object, backLabel: String });
const emit = defineEmits(['answer', 'back', 'update']);
const set = (name, value) => emit('update', name, value);
const findings = computed(() => props.question.fields.filter((f) => f.name.startsWith('finding:')));
const blocks = computed(() => findings.value.filter((f) => f.meta.kind === 'block'));
const notes = computed(() => findings.value.filter((f) => f.meta.kind !== 'block'));
const reportFields = computed(() => props.question.fields.filter((f) => f.meta?.group === 'report'));
const byName = computed(() => Object.fromEntries(props.question.fields.map((f) => [f.name, f])));
const reason = (f) => f.name.replace(/^finding:/, 'reason:');
const reasonText = (f) => f.name.replace(/^finding:/, 'reason_text:');
const left = computed(() =>
  reviewRemaining(
    blocks.value.map((f) => ({
      value: props.values[f.name],
      chip: props.values[reason(f)],
      text: props.values[reasonText(f)],
    })),
  ),
);
const submit = computed(() =>
  reviewSubmit(
    findings.value.map((f) => ({ value: props.values[f.name], step: f.meta.fix_step })),
    props.question.submit_label,
  ),
);
const verdict = computed(
  () =>
    props.session.approval?.verdict || (blocks.value.length ? '재검토' : notes.value.length ? '조건부' : '승인 권고'),
);
</script>
<template>
  <div
    class="ca-card ca-question ca-review"
    role="form"
    :aria-label="question.title"
    :data-qid="question.id"
    @keydown.enter="$event.target.tagName === 'INPUT' && !left && emit('answer')"
  >
    <p class="ca-step-label">STEP 7 · 승인 검토 · 담당자 확인</p>
    <div class="ca-rv-head">
      <h3>승인 전 확인</h3>
      <span class="ca-rv-verdict" :data-verdict="verdict">{{ verdict }}</span>
    </div>
    <dl class="ca-rv-summary">
      <div>
        <dt>막는 것</dt>
        <dd>{{ blocks.length }}건</dd>
      </div>
      <div>
        <dt>참고</dt>
        <dd>{{ notes.length }}건</dd>
      </div>
      <template v-if="session.simulation?.candidatePrice != null"
        ><div>
          <dt>제안가</dt>
          <dd>{{ usd(session.simulation.candidatePrice) }}</dd>
        </div>
        <div>
          <dt>시간당 원가</dt>
          <dd>{{ usd(session.simulation.hourlyCost) }}</dd>
        </div></template
      >
    </dl>
    <section v-if="blocks.length" class="ca-rv-section">
      <h4>
        <i class="ca-rv-mark" data-kind="block" aria-hidden="true"></i>막는 것
        <small>고칠지, 그대로 진행할지 골라 주세요</small>
      </h4>
      <article v-for="f in blocks" :key="f.name" class="ca-rv-item">
        <div class="ca-rv-row">
          <span class="ca-rv-level">{{ f.meta.level || '재검토' }}</span>
          <p class="ca-rv-msg">{{ f.meta.message }}</p>
        </div>
        <p v-if="f.meta.todo && values[f.name] === 'fix'" class="ca-rv-todo">
          → '{{ f.meta.fix_step }}'에서: {{ f.meta.todo }}
        </p>
        <div v-if="f.meta.suggestion" class="ca-rv-sug">
          <span class="ca-rv-sug-k">권장 조치</span>
          <div>
            <b>{{ f.meta.suggestion.label }}</b
            ><small>{{ f.meta.suggestion.effect }}</small>
          </div>
        </div>
        <div class="ca-rv-actions" role="radiogroup" aria-label="처리 방법">
          <button
            v-for="o in f.options"
            :key="o.value"
            type="button"
            class="ca-rv-act"
            role="radio"
            :aria-checked="values[f.name] === o.value"
            :aria-pressed="values[f.name] === o.value"
            @click="set(f.name, o.value)"
          >
            <b>{{ o.label }}</b
            ><small>{{
              o.value === 'fix' && f.meta.fix_step ? "'" + f.meta.fix_step + "' 단계로" : RV_ACTION_HINT[o.value]
            }}</small>
          </button>
        </div>
        <div v-if="values[f.name] === 'proceed' && byName[reason(f)]" class="ca-rv-chips">
          <span>진행 사유</span>
          <label v-for="o in byName[reason(f)].options" :key="o.value" class="ca-chip"
            ><input
              type="radio"
              :name="reason(f)"
              :value="o.value"
              :checked="values[reason(f)] === o.value"
              @change="set(reason(f), o.value)"
            /><span>{{ o.label }}</span></label
          >
          <input
            v-if="values[reason(f)] === 'other' && byName[reasonText(f)]"
            type="text"
            class="ca-rv-text"
            :name="reasonText(f)"
            :value="values[reasonText(f)]"
            placeholder="사유를 짧게 적어 주세요"
            maxlength="80"
            @input="set(reasonText(f), $event.target.value)"
          />
        </div>
      </article>
    </section>
    <section v-if="notes.length" class="ca-rv-section">
      <h4>
        <i class="ca-rv-mark" aria-hidden="true"></i>참고 <small>보고서에 단서로 들어가요 · 고칠 것만 고르세요</small>
      </h4>
      <ul class="ca-rv-notes">
        <li v-for="f in notes" :key="f.name" class="ca-rv-note">
          <span
            >{{ f.meta.message
            }}<small v-if="f.meta.todo && values[f.name] === 'fix'" class="ca-rv-todo"
              >→ '{{ f.meta.fix_step }}'에서: {{ f.meta.todo }}</small
            ></span
          >
          <button
            v-if="f.options.some((o) => o.value === 'fix')"
            type="button"
            class="ca-btn ca-btn-text ca-rv-fix"
            :title="`'${f.meta.fix_step}' 단계로 돌아가 고쳐요`"
            :aria-pressed="values[f.name] === 'fix'"
            @click="set(f.name, values[f.name] === 'fix' ? 'ack' : 'fix')"
          >
            고치기 →
          </button>
        </li>
      </ul>
    </section>
    <section v-if="reportFields.length" class="ca-rv-section ca-rv-meta">
      <h4>보고서 표지 정보 <small>비우면 보고서에 기입 칸으로 남아요</small></h4>
      <div class="ca-rv-fields">
        <label v-for="f in reportFields" :key="f.name" class="ca-rv-field"
          ><span>{{ f.label }}</span
          ><input
            :type="f.name.startsWith('schedule_') ? 'date' : 'text'"
            class="ca-rv-text"
            :name="f.name"
            :value="values[f.name]"
            :placeholder="f.hint"
            maxlength="60"
            @input="set(f.name, $event.target.value)"
        /></label>
      </div>
    </section>
    <div class="ca-actions ca-rv-foot" :data-mode="submit.fix ? 'fix' : null">
      <button v-if="backLabel" type="button" class="ca-btn ca-btn-text ca-back" @click="emit('back')">
        {{ backLabel }}
      </button>
      <span class="ca-rv-left" aria-live="polite">{{
        left ? '막는 것 ' + left + '개 남음' : submit.fix ? submit.note : '모두 정했어요'
      }}</span
      ><button type="button" class="ca-btn ca-btn-primary" data-submit :disabled="left > 0" @click="emit('answer')">
        {{ submit.label }}
      </button>
    </div>
    <slot />
  </div>
</template>
