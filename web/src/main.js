import { createApp } from 'vue';
import App from './App.vue';
import { normalizeLegacyHash, createSiteRouter } from './router.js';
import './styles/legacy.css';

// 예전 주소(#catalog, #dashboard/general/aws-oracle …)로 들어와도 같은 화면을 연다.
function fixLegacyHash() {
  const fixed = normalizeLegacyHash(location.hash);
  if (fixed) history.replaceState(history.state, '', location.pathname + location.search + fixed);
}
fixLegacyHash();
const router = createSiteRouter();
window.addEventListener('hashchange', () => {
  const fixed = normalizeLegacyHash(location.hash);
  if (fixed) router.replace(fixed.slice(1));
});

createApp(App).use(router).mount('#app');
