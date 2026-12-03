<script setup>
import { vSectionEnter } from '../directives/workspaceMotion.js';
import { computed, defineAsyncComponent } from 'vue';
import { useRoute } from 'vue-router';

const sections = [
  {
    path: '/cost', tab: '청구서 분석', className: 'invoice-page', host: 'costAgentHost', label: '청구 원가 분석',
    title: '청구서 분석 ·', emphasis: '원가 검토', description: '청구 내역을 확인하고 GPU 원가와 판매가격의 근거를 정리합니다.',
    component: defineAsyncComponent(() => import('../components/cost/InvoiceAnalysis.vue')),
  },
  {
    path: '/cost/simulation', tab: '제안가 × 수익성 분석', className: 'simulation-page', host: 'reportSensitivityHost', label: '제안가 검토',
    title: '제안가 ×', emphasis: '수익성 분석', description: '청구서 보고서의 제안가로 과금 가동률별 손익을 확인합니다.',
    component: defineAsyncComponent(() => import('../components/cost/ReportSensitivity.vue')),
  },
  {
    path: '/cost/forecast', tab: '장기계약 시뮬레이션', className: 'forecast-page', host: 'costForecastHost', label: '장기계약 검토',
    title: '장기계약 ·', emphasis: '가격 변동 시뮬레이션', description: '계약 기간 동안 시장 단가가 움직이는 범위에서 제안가가 어느 수준인지 확인합니다.',
    component: defineAsyncComponent(() => import('./ForecastView.vue')),
  },
];

const route = useRoute();
const page = computed(() => sections.find(item => item.path === route.path.replace(/\/$/, '')) || sections[0]);
</script>

<template>
  <section id="v-cost" class="view">
    <div class="cp-page" :class="page.className">
      <header v-section-enter class="cp-hero">
        <span class="banner-label">{{ page.label }}</span>
        <h1>{{ page.title }} <em>{{ page.emphasis }}</em></h1>
        <p>{{ page.description }}</p>
      </header>
      <nav id="costTabs" class="cost-tabs" aria-label="원가 작업 선택">
        <div class="cost-tabs-in" role="tablist">
          <RouterLink v-for="item in sections" :key="item.path" role="tab" :to="item.path" :aria-selected="item === page" :aria-current="item === page ? 'page' : undefined">
            <span class="ct-title">{{ item.tab }}</span>
          </RouterLink>
        </div>
      </nav>
      <div :id="page.host"><component :is="page.component" /></div>
    </div>
  </section>
</template>
