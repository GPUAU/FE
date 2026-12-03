<script setup>
import { computed } from 'vue';
import { describeSources } from '../../lib/query-agent.js';
const props = defineProps({ metadata: Object });
const sources = computed(() => describeSources(props.metadata));
</script>
<template>
  <template v-if="sources.items.length">
    <h4>출처·수집 시각</h4>
    <ul><li v-for="(source, i) in sources.items" :key="i"><b>{{ source.provider }}</b> ·
      <a v-if="source.href" :href="source.href" target="_blank" rel="noopener noreferrer">{{ source.label }}</a><template v-else>{{ source.label }}</template>
    </li></ul>
    <small v-if="sources.when">수집 시각 {{ sources.when }}</small>
    <small v-if="metadata.sources_truncated">출처가 많아 일부만 표시합니다.</small>
  </template>
</template>
