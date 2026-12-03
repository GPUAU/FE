<script setup>
import { computed } from 'vue';
import { fmt, isNum, labelOf, money, summaryRows } from '../../lib/query-result-chart.js';
const props = defineProps({ records: { type: Object, required: true }, summary: { type: Object, default: null } });
const headers = computed(() =>
  props.records.columns.map((key) => ({
    key,
    title: labelOf(key),
    numeric: props.records.rows.every((row) => row[key] == null || isNum(row[key])),
  })),
);
const groups = computed(() => (props.summary ? summaryRows(props.summary, props.records.rows) : []));
</script>

<template>
  <div class="tw">
    <table v-if="summary">
      <thead>
        <tr>
          <th>{{ labelOf(summary.s) }}</th>
          <th class="n">마지막</th>
          <th class="n">기간 최저~최고</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="group in groups" :key="group.name">
          <td>{{ group.name }}</td>
          <td class="n">{{ money(group.last, summary.y) }}</td>
          <td class="n">{{ money(group.lo, summary.y) }}~{{ money(group.hi, summary.y) }}</td>
        </tr>
      </tbody>
    </table>
    <table v-else>
      <thead>
        <tr>
          <th v-for="header in headers" :key="header.key" :class="{ n: header.numeric }">{{ header.title }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in records.rows" :key="i">
          <td v-for="header in headers" :key="header.key" :class="{ n: header.numeric }">
            {{ fmt(row[header.key], header.key) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
