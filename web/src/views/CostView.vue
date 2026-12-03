<script setup>
// 원가·제안가 (#/cost, #/cost/simulation, #/cost/forecast). 기존 cost-workspace.js 의 탭 틀을 템플릿으로 옮기고,
// 각 탭의 본문은 기존 모듈을 옮긴 lib/legacy/*.js 가 그린다 (템플릿으로 다시 쓴 것이 아니라 감싼 것).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api/client.js';
import { acceptCost, invalidateCost } from '../stores/quote.js';
import { costReport, saveContractHandoff, saveCostReport, takeContractHandoff } from '../stores/cost-report.js';

const PAGES = {
  agent: {
    pageClass: 'invoice-page', label: '청구 원가 분석', title: '청구서 분석 ·', emphasis: '원가 검토',
    description: '청구 내역을 확인하고 GPU 원가와 판매가격의 근거를 정리합니다.',
    hostId: 'costAgentHost', loading: '청구서 분석을 불러오고 있습니다.',
  },
  simulation: {
    pageClass: 'simulation-page', label: '제안가 검토', title: '제안가 ×', emphasis: '수익성 분석',
    description: '청구서 보고서의 제안가로 과금 가동률별 손익을 확인합니다.',
    hostId: 'reportSensitivityHost', loading: '민감도와 히트맵을 불러오고 있습니다.',
  },
  forecast: {
    pageClass: 'forecast-page', label: '장기계약 검토', title: '장기계약 ·', emphasis: '가격 변동 시뮬레이션',
    description: '계약 기간 동안 시장 단가가 움직이는 범위에서 제안가가 어느 수준인지 확인합니다.',
    hostId: 'costForecastHost', loading: '장기계약 시뮬레이션을 불러오고 있습니다.',
  },
};
const TABS = [
  { id: 'agent', title: '청구서 분석', href: '#/cost' },
  { id: 'simulation', title: '제안가 × 수익성 분석', href: '#/cost/simulation' },
  { id: 'forecast', title: '장기계약 시뮬레이션', href: '#/cost/forecast' },
];

const route = useRoute();
const router = useRouter();
const tab = { 'cost-simulation': 'simulation', 'cost-forecast': 'forecast' }[route.name] || 'agent';
const page = computed(() => PAGES[tab]);
const host = ref(null);
// 탭을 바꾸거나 화면을 떠나면 늦게 도착한 응답이 화면을 덮어쓰지 않게 한다 (기존 revision 검사)
let alive = true;

async function renderAgent(el) {
  const { mountAgentWorkspace } = await import('../lib/legacy/cost-agent-ui.js');
  if (!alive) return;
  let models = [];
  try { models = (await api('/api/v1/catalog'))?.result?.models || []; } catch { /* 모델 목록 없이도 시작 가능 */ }
  if (!alive) return;
  // 진행 중인 세션은 모듈 안에 남아 화면을 다시 열면 이어서 보인다. 이전 마운트의 타이머는 다음 마운트가 정리한다 (기존 동작).
  mountAgentWorkspace({
    host: el, models,
    onResult(result, basis) {
      acceptCost(result);
      saveCostReport(basis);
    },
    onInvalidate() {
      saveCostReport(null);
      invalidateCost();
    },
    onReviewSensitivity(basis) {
      saveCostReport(basis);
      router.push('/cost/simulation');
    },
  });
}

async function renderSimulation(el) {
  try {
    const [{ mountReportSensitivity }, { missingReportDetails, normalizeReportBasis, reportBasis, reportSessionIdFromLink, sameReportBasis }] = await Promise.all([
      import('../lib/legacy/report-sensitivity-ui.js'),
      import('../lib/report-sensitivity.js'),
    ]);
    if (!alive) return;
    const initial = normalizeReportBasis(costReport());
    async function restoreDetails(sessionId) {
      const response = await fetch('/agent/v1/agent/sessions/' + encodeURIComponent(sessionId), { cache: 'no-store' });
      if (!response.ok) throw new Error('원본 완료 보고서를 불러오지 못했습니다. 보고서 링크를 확인해 주세요.');
      const basis = reportBasis(await response.json());
      if (!sameReportBasis(initial, basis)) throw new Error('현재 표에 적용한 보고서와 조건이 다릅니다.');
      if (missingReportDetails(basis)) throw new Error('완료 보고서에 연간 운영비 또는 감가상각비가 확인되지 않습니다.');
      if (alive) saveCostReport(basis);
      return basis;
    }
    let applied = initial;
    if (missingReportDetails(initial) && initial.sessionId) {
      try { applied = await restoreDetails(initial.sessionId); } catch { /* 원본 보고서 링크로 다시 불러올 수 있다 */ }
      if (!alive) return;
    }
    mountReportSensitivity(el, applied, async (link) => {
      const sessionId = reportSessionIdFromLink(link, location.origin);
      if (!sessionId) throw new Error('이 사이트의 보고서 PDF 또는 엑셀 링크를 입력해 주세요.');
      return restoreDetails(sessionId);
    }, {
      onSimulate(handoff) {
        saveContractHandoff(handoff);
        router.push('/cost/forecast');
      },
    });
  } catch (error) {
    if (!alive) return;
    (el.shadowRoot || el).textContent = '시뮬레이터를 불러오지 못했습니다. ' + error.message;
  }
}

// 장기계약 시뮬레이션 (기존 montecarlo-scenario.js 를 옮긴 모듈). 기존처럼 #v-forecast 영역을 이 탭 안에 둔다.
let forecastModule = null;
async function renderForecast() {
  forecastModule = await import('../lib/legacy/contract-scenario.js');
  if (!alive) return;
  const handoff = takeContractHandoff();
  if (handoff) forecastModule.apply(handoff);
  forecastModule.render(forecastView.value);
}

const forecastView = ref(null);
onMounted(() => ({ simulation: renderSimulation, forecast: renderForecast }[tab] || renderAgent)(host.value));
onBeforeUnmount(() => { alive = false; forecastModule?.unmount(); });
</script>

<template>
  <section id="v-cost" class="view">
    <div :class="[page.pageClass, 'cp-page']">
      <header class="cp-hero">
        <span class="banner-label">{{ page.label }}</span>
        <h1>{{ page.title }} <em>{{ page.emphasis }}</em></h1>
        <p>{{ page.description }}</p>
      </header>
      <nav id="costTabs" class="cost-tabs" aria-label="원가 작업 선택">
        <div class="cost-tabs-in" role="tablist">
          <a v-for="t in TABS" :key="t.id" role="tab" :href="t.href" :aria-selected="String(t.id === tab)" :aria-current="t.id === tab ? 'page' : undefined">
            <span class="ct-title">{{ t.title }}</span>
          </a>
        </div>
      </nav>
      <div v-if="tab === 'forecast'" :id="page.hostId"><section id="v-forecast" ref="forecastView" class="view"></section></div>
      <div v-else :id="page.hostId" ref="host"><p role="status">{{ page.loading }}</p></div>
    </div>
  </section>
</template>
