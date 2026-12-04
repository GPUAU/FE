import { createRouter, createWebHistory } from 'vue-router';
import { legacyHashToPath } from './lib/app-path.js';

// 화면 경로 (/home, /catalog/gpu/H100 …). 예전 해시 주소(#/home, #catalog/gpu/H100)는 main.js 가 lib/app-path.js 로 바꿔 연다.
export const routes = [
  { path: '/', redirect: '/home' },
  { path: '/home', name: 'home', component: () => import('./views/HomeView.vue'), meta: { body: ['signature-page', 'is-home'], market: false } },
  { path: '/catalog/:rest(.*)*', name: 'catalog', component: () => import('./views/CatalogView.vue'), meta: { body: ['research-catalog', 'gpu-explorer', 'is-catalog'] } },
  { path: '/compare/:rest(.*)*', redirect: to => ({ path: '/catalog' + (to.params.rest?.length ? '/models/' + to.params.rest[0] : ''), query: to.query }) },
  { path: '/dashboard/:rest(.*)*', name: 'dashboard', component: () => import('./views/DashboardView.vue'), meta: { body: ['research-catalog'] } },
  { path: '/trend', name: 'trend', component: () => import('./views/TrendView.vue'), meta: { body: ['research-catalog', 'research-trend'] } },
  { path: '/cost', name: 'cost', component: () => import('./views/CostView.vue'), meta: { body: ['cost-workbench', 'invoice-analysis'] } },
  { path: '/cost/simulation', name: 'cost-simulation', component: () => import('./views/CostView.vue'), meta: { body: ['cost-workbench', 'lease-simulation'] } },
  { path: '/cost/forecast', name: 'cost-forecast', component: () => import('./views/CostView.vue'), meta: { body: ['cost-workbench', 'contract-forecast', 'lease-simulation'] } },
  // 예전 원가 탭 주소 (#cost/manual, #cost/datacenter) 는 같은 검토 화면으로 연결한다
  { path: '/cost/:old(manual|datacenter)', redirect: '/cost/simulation' },
  { path: '/cost/:rest(.*)*', redirect: '/cost' },
  { path: '/discounts', name: 'discounts', component: () => import('./views/DiscountsView.vue'), meta: { body: ['research-catalog'], market: false } },
  // 장기계약 시뮬레이션은 원가·제안가의 탭으로 옮겨졌다 (기존 cost-workspace.js 와 같음)
  { path: '/forecast', redirect: '/cost/forecast' },
  { path: '/agent', name: 'agent', component: () => import('./views/AgentView.vue'), meta: { market: false, band: ['AI 질의', 'Pricing Copilot', 'GPU 가격과 상품 조건을 질문하고 출처를 확인합니다.'] } },
  // 예전 메뉴 주소
  { path: '/qa', redirect: '/trend' },
  { path: '/data', redirect: '/trend' },
  { path: '/:pathMatch(.*)*', redirect: '/home' },
];

// 예전 주소(/#/catalog, /#dashboard/general/aws-oracle …)로 들어와도 같은 화면을 연다.
// 라우터는 만들 때 현재 주소를 읽으므로 그 전에 경로 주소로 바꿔 둔다.
const legacy = legacyHashToPath(location.hash);
if (legacy) history.replaceState(history.state, '', legacy);

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, from) => (to.name !== from.name ? { top: 0 } : false),
});
