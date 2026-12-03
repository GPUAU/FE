<script setup>
// GPU 모델 단추 줄 (기존 research-workspace.js tabs)
import { chipModels, distinctCount } from '../../lib/providers.js';

const props = defineProps({ models: Array, selected: String, attr: String, rows: Array, term: String, busy: { type: String, default: '' } });
const emit = defineEmits(['select']);
const offers = model => distinctCount(props.rows.filter(r => r.model_name === model && r.contract_type === props.term), 'offer_id');
</script>

<template>
  <div class="cp-explorer-head"><h2>GPU 모델</h2><span class="rw-muted">선택한 계약 유형의 수집 오퍼</span></div>
  <div class="cp-model-tabs" role="group" aria-label="GPU 모델 선택">
    <button v-for="m in chipModels(models)" :key="m" type="button" :[attr]="m" :aria-pressed="String(m === selected)" :aria-busy="busy === m ? 'true' : null" @click="emit('select', m, $event.currentTarget)">
      <img src="/static/icons/nvidia.svg" alt=""><b>{{ m }}</b><span>{{ offers(m) }} 오퍼</span>
    </button>
  </div>
</template>
