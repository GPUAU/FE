<script setup>
import { valueOrUnknown } from '../../lib/format.js';

defineProps({
  title: { type: String, required: true },
  fields: { type: Array, required: true },
});
</script>

<template>
  <section class="mv-detail-section">
    <h3>{{ title }}</h3>
    <dl>
      <div v-for="([label, value], i) in fields" :key="i">
        <dt>{{ label }}</dt>
        <dd>{{ valueOrUnknown(value) }}</dd>
      </div>
      <slot />
    </dl>
  </section>
</template>
