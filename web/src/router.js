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
  { path: '/discounts', name: 'discounts', component: () => import('./views/DiscountsView.vue'), meta: { body: ['research-catalog'] } },
  { path: '/forecast', name: 'forecast', component: () => import('./views/ForecastView.vue') },
  { path: '/agent', name: 'agent', component: () => import('./views/AgentView.vue') },
  // 예전 메뉴 주소
  { path: '/qa', redirect: '/trend' },
  { path: '/data', redirect: '/trend' },
  { path: '/:pathMatch(.*)*', redirect: '/home' },
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: (to, from) => (to.name !== from.name ? { top: 0 } : false),
});

/** '#catalog/gpu/H100?x=1' → '#/catalog/gpu/H100?x=1'. 이미 '#/' 형식이면 그대로. */
export function normalizeLegacyHash(hash) {
  if (!hash || hash === '#' || hash.startsWith('#/')) return null;
  return '#/' + hash.slice(1);
}
