<script setup>
// USD 가격 + 원화 참고값 (기존 requirements-v02.js fxPrice/refreshKrw)
import { computed } from 'vue';
import { isNumeric, money } from '../lib/format.js';
import { krwCompact, krwText } from '../lib/fx.js';
import { fxState } from '../stores/fx.js';

const props = defineProps({
  usd: { default: null },
  upper: { default: null },
  compact: { type: Boolean, default: false },
});
const valid = computed(() => isNumeric(props.usd));
const krw = computed(() => props.compact
  ? krwCompact(props.usd, props.upper, fxState.fx, fxState.manual)
  : krwText(props.usd, fxState.fx, fxState.manual));
</script>

<template>
  <template v-if="valid">{{ money(usd) }}<small class="v02-krw">{{ krw }}</small></template>
  <template v-else>—</template>
</template>
