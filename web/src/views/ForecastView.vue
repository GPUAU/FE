<script setup>
// 장기계약 가격 변동 시뮬레이션 (#/forecast). 화면 구성과 계산은 기존 montecarlo-scenario.js 를 옮긴 모듈이 그린다.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { render, unmount } from '../lib/legacy/contract-scenario.js';

const root = ref(null);
onMounted(() => render(root.value));
onBeforeUnmount(unmount);
</script>

<template>
  <section id="v-forecast" ref="root" class="view"></section>
</template>
