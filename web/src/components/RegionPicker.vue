<script setup>
// 리전·사업자 고르기 (기존 region-display.js 의 select 대체 UI).
// 실제 값은 숨긴 <select> 가 갖고, 보이는 단추와 목록은 같은 모양을 그린다.
import { computed, nextTick, ref } from 'vue';
import { regionLabels } from '../lib/region-display.js';

const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  options: { type: Array, required: true }, // [[value, text, disabled?]]
  modelValue: { type: String, default: '' },
  kind: { type: String, default: 'region' }, // region | pair-region | plain
  pair: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);
let counter = 0;
const listId = `region-options-${props.id}-${counter++}`;
const open = ref(false);
const trigger = ref(null), list = ref(null), wrapper = ref(null);

function parts([value, text]) {
  const isAll = !value || value === 'ALL';
  if (props.kind === 'plain') return { place: text, code: '' };
  if (props.kind === 'pair-region') {
    const suffix = ' · ' + value;
    const fallback = String(text).endsWith(suffix) ? String(text).slice(0, -suffix.length) : '지역 미확인';
    return { place: isAll ? '전체' : regionLabels[value] || fallback, code: isAll ? '' : value };
  }
  return { place: isAll ? '전체 지역' : regionLabels[value] || text, code: isAll || !regionLabels[value] ? '' : value };
}
const current = computed(() => parts(props.options.find(option => option[0] === props.modelValue) || props.options[0] || ['', '']));

function close() { open.value = false; }
async function toggle() {
  open.value = !open.value;
  if (open.value) { await nextTick(); list.value?.querySelector('[aria-selected="true"]')?.focus(); }
}
function choose(value) {
  close();
  emit('update:modelValue', value);
  nextTick(() => trigger.value?.focus({ preventScroll: true }));
}
async function onKey(event) {
  if (event.key === 'Escape') { event.preventDefault(); close(); trigger.value?.focus(); return; }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  open.value = true;
  await nextTick();
  const rows = [...list.value.querySelectorAll('button:not(:disabled)')];
  const at = rows.indexOf(document.activeElement);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
    : at < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1)
      : (at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
  rows[index]?.focus();
}
function onFocusOut() { queueMicrotask(() => { if (!wrapper.value?.contains(document.activeElement)) close(); }); }
</script>

<template>
  <div ref="wrapper" class="region-picker" :class="{ 'region-picker--pair': pair }" @keydown="onKey" @focusout="onFocusOut">
    <select :id="id" class="region-native" tabindex="-1" aria-hidden="true" data-region-enhanced="true" :value="modelValue" :disabled="disabled"
      @change="emit('update:modelValue', $event.target.value)">
      <option v-for="(option, index) in options" :key="index" :value="option[0]" :disabled="option[2]">{{ option[1] }}</option>
    </select>
    <button :id="`${id}-trigger`" ref="trigger" type="button" class="region-trigger" :aria-label="label" aria-haspopup="listbox"
      :aria-expanded="String(open)" :aria-controls="listId" :disabled="disabled" @click.prevent.stop="toggle">
      <span class="region-place">{{ current.place }}</span><span v-if="current.code" class="region-code">{{ current.code }}</span>
    </button>
    <div v-show="open" :id="listId" ref="list" class="region-options" role="listbox" :aria-label="label">
      <button v-for="(option, index) in options" :key="index" type="button" role="option" class="region-option" tabindex="-1"
        :aria-selected="String(option[0] === modelValue)" :disabled="option[2]"
        @pointerdown="event => { if (event.pointerType === 'mouse' && event.button === 0) event.preventDefault(); }"
        @click.prevent.stop="choose(option[0])">
        <span class="region-place">{{ parts(option).place }}</span><span v-if="parts(option).code" class="region-code">{{ parts(option).code }}</span>
      </button>
    </div>
  </div>
</template>
