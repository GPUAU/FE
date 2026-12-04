import { createApp } from 'vue';
import App from './App.vue';
import { isAppPath, legacyHashToPath } from './lib/app-path.js';
import { router } from './router.js';
import './styles/legacy.css';
import { installEvidenceClicks } from './stores/evidence.js';

// 첫 주소의 예전 해시는 router.js 가 바꾼다. 페이지 안에서 예전 해시 링크로 옮겨도 같은 화면을 연다.
window.addEventListener('hashchange', () => {
  const path = legacyHashToPath(location.hash);
  if (path) router.replace(path);
});

// 화면 링크(<a href="/catalog">)는 페이지를 새로 받지 않고 라우터로 연다. v-html·그림자 DOM 안의 링크도 같다.
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const a = event.composedPath().find(el => el instanceof HTMLAnchorElement && el.hasAttribute('href'));
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !isAppPath(url.pathname)) return;
  if (url.pathname === location.pathname && url.search === location.search && url.hash) return; // 같은 화면 안 이동
  event.preventDefault();
  router.push(url.pathname + url.search + url.hash);
});

installEvidenceClicks();
createApp(App).use(router).mount('#app');
