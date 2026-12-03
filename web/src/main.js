import { createApp } from 'vue';
import App from './App.vue';
import CopilotPanel from './components/copilot/CopilotPanel.vue';
import { normalizeLegacyHash, createSiteRouter } from './router.js';
import './styles/legacy.css';

// 예전 주소(#catalog, #dashboard/general/aws-oracle …)로 들어와도 같은 화면을 연다.
function fixLegacyHash() {
  const fixed = normalizeLegacyHash(location.hash);
  if (fixed) history.replaceState(history.state, '', location.pathname + location.search + fixed);
}
if (new URLSearchParams(location.search).get('agentEmbed') === '1') {
  const host = document.getElementById('app');
  host.id = 'agentEmbeddedPanel';
  host.classList.add('copilot-layout');
  document.body.classList.add('agent-widget-embedded');
  createApp(CopilotPanel, { withReset: true }).mount(host);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && window.parent !== window) {
      event.preventDefault();
      window.parent.postMessage({ type: 'gpu-agent-minimize' }, location.origin);
    }
  });
} else {
  fixLegacyHash();
  const router = createSiteRouter();
  window.addEventListener('hashchange', () => {
    const fixed = normalizeLegacyHash(location.hash);
    if (fixed) router.replace(fixed.slice(1));
  });
  createApp(App).use(router).mount('#app');
}
