<script setup>
import { computed } from 'vue';
import { parseHint, docLabel, fieldPlaceholder } from '../../lib/invoice.js';
const props = defineProps({ field: Object, currency: String, table: Boolean });
const value = defineModel();
const hint = computed(() => parseHint(props.field.hint));
</script>
<template>
  <label class="ca-field" :class="{ 'ca-frow': table }" :for="'ca-f-' + field.name">
    <span :class="{ 'ca-frow-k': table }">{{ field.label }}</span>
    <select v-if="field.type === 'select'" :id="'ca-f-' + field.name" v-model="value" :name="field.name">
      <option v-if="field.value == null" value="">선택</option>
      <option v-for="o in field.options" :key="o.value" :value="String(o.value)">{{ o.label }}</option>
    </select>
    <input
      v-else
      :id="'ca-f-' + field.name"
      v-model="value"
      :name="field.name"
      :type="field.type === 'number' ? 'number' : 'text'"
      step="any"
      :placeholder="fieldPlaceholder(field, currency)"
      :required="field.required"
    />
    <template v-if="table">
      <span class="ca-frow-src"
        ><span v-for="d in hint.docs" :key="d" class="ca-src-doc" :title="d">{{ docLabel(d).short }}</span
        ><span v-if="!hint.docs.length && !hint.grade" class="ca-muted">—</span
        ><small v-for="(n, i) in hint.notes" :key="i">{{ n }}</small></span
      >
      <span class="ca-frow-check"
        ><span v-if="hint.check" class="ca-src-check" :data-ok="String(hint.check.ok)"
          >{{ hint.check.ok ? '문장과 일치' : '표와 문장 다름'
          }}{{ hint.check.value ? ' · ' + hint.check.value : '' }}</span
        ><small v-if="hint.check?.rest">{{ hint.check.rest }}</small></span
      >
    </template>
    <small v-else-if="field.hint">{{ field.hint }}</small>
  </label>
</template>
