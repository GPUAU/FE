import { createRouter, createWebHashHistory } from 'vue-router';

// 화면 경로. 기존 사이트의 #home, #catalog/gpu/H100 같은 주소는 main.js 에서 #/home 형식으로 바꿔 연다.
export const routes = [
  { path: '/', redirect: '/home' },
  { path: '/home', name: 'home', component: () => import('./views/HomeView.vue'), meta: { body: ['signature-page', 'is-home'], market: false } },
  { path: '/catalog/:rest(.*)*', name: 'catalog', component: () => import('./views/CatalogView.vue'), meta: { body: ['research-catalog', 'gpu-explorer', 'is-catalog'] } },
  { path: '/compare/:rest(.*)*', redirect: to => ({ path: '/catalog' + (to.params.rest?.length ? '/models/' + to.params.rest[0] : ''), query: to.query }) },
  { path: '/dashboard/:rest(.*)*', name: 'dashboard', component: () => import('./views/DashboardView.vue'), meta: { body: ['research-catalog'] } },
  { path: '/trend', name: 'trend', component: () => import('./views/TrendView.vue'), meta: { body: ['research-catalog', 'research-trend'] } },
  { path: '/cost', name: 'cost', component: () => import('./views/CostView.vue'), meta: { body: ['cost-workbench', 'invoice-analysis'] } },
  { path: '/cost/simulation', name: 'cost-simulation', component: () => import('./views/CostView.vue'), meta: { body: ['cost-workbench', 'lease-simulation'] } },
  // 예전 원가 탭 주소 (#cost/manual, #cost/datacenter) 는 같은 검토 화면으로 연결한다
  { path: '/cost/:old(manual|datacenter)', redirect: '/cost/simulation' },
  { path: '/cost/:rest(.*)*', redirect: '/cost' },
  { path: '/discounts', name: 'discounts', component: () => import('./views/DiscountsView.vue'), meta: { body: ['research-catalog'], market: false } },
  { path: '/forecast', redirect: '/cost/forecast' },
  { path: '/cost/forecast', name: 'cost-forecast', component: () => import('./views/CostView.vue'), meta: { body: ['cost-workbench', 'lease-simulation', 'contract-forecast'] } },
  { path: '/bizcase', name: 'bizcase', component: () => import('./views/BizcaseView.vue'), meta: { investmentPage: '사업성 분석', band: ['사업성 검토', '투자수익률 IRR', '연간 현금흐름과 목표 IRR 기준가격을 검토합니다.'] } },
  { path: '/decision', name: 'decision', component: () => import('./views/DecisionView.vue'), meta: { investmentPage: '가격 검토', band: ['PRICE REVIEW', '가격 검토', '원가 · 가동률 · IRR · 시뮬레이션을 같은 입력으로 검토합니다.'] } },
  { path: '/agent', name: 'agent', component: () => import('./views/AgentView.vue'), meta: { market: false, band: ['AI 질의', 'Pricing Copilot', 'GPU 가격과 상품 조건을 질문하고 출처를 확인합니다.'] } },
  // 예전 메뉴 주소
  { path: '/qa', redirect: '/trend' },
  { path: '/data', redirect: '/trend' },
  { path: '/:pathMatch(.*)*', redirect: '/home' },
];

export function createSiteRouter(history = createWebHashHistory()) {
  return createRouter({
    history,
    routes,
    scrollBehavior: (to, from) => (to.name !== from.name ? { top: 0 } : false),
  });
}

/** '#catalog/gpu/H100?x=1' → '#/catalog/gpu/H100?x=1'. 이미 '#/' 형식이면 그대로. */
export function normalizeLegacyHash(hash) {
  if (!hash || hash === '#' || hash.startsWith('#/')) return null;
  return '#/' + hash.slice(1);
}
