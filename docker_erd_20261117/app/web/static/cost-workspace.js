/* 원가·제안가 화면을 '작업 선택 탭'으로 정리한다.
 *   #cost            청구서로 산정 (AI 원가 에이전트) — 기본
 *   #cost/simulation 청구서 보고서의 제안가를 적용한 손익 민감도
 *   #cost/manual, #cost/datacenter 이전 링크도 같은 검토 화면으로 연결
 *   #cost/forecast   장기계약 시뮬레이션 (montecarlo-scenario.js 화면을 이 탭 안에 둔다). 이전 #forecast 링크도 여기로 연결
 * data-center-launcher.js 다음에 불러야 한다.
 */
(() => {
  if (typeof RENDER === 'undefined' || !RENDER.cost) return;
  let revision = 0;
  const reportKey = 'gpuau.report-sensitivity.v1';
  let report;
  try { report = JSON.parse(sessionStorage.getItem(reportKey)); } catch { /* Browser storage is optional. */ }
  function saveReport(basis) {
    report = basis;
    try {
      if (basis) sessionStorage.setItem(reportKey, JSON.stringify(basis));
      else sessionStorage.removeItem(reportKey);
    } catch { /* The same-page handoff still works. */ }
  }
  const TABS = [
    { id: 'agent', title: '청구서 분석' },
    { id: 'simulation', title: '제안가 × 수익성 분석' },
    { id: 'forecast', title: '장기계약 시뮬레이션' }
  ];
  // 제안가 × 수익성 분석에서 고른 계약 기간·계약가를 장기계약 시뮬레이션 탭으로 넘긴다 (새로고침해도 한 번은 적용)
  const handoffKey = 'gpuau.contract-handoff.v1';
  function saveHandoff(value) {
    try {
      if (value) sessionStorage.setItem(handoffKey, JSON.stringify(value));
      else sessionStorage.removeItem(handoffKey);
    } catch { /* The same-page handoff still works through window.GpuContractScenario. */ }
  }
  function takeHandoff() {
    let value = null;
    try { value = JSON.parse(sessionStorage.getItem(handoffKey)); } catch { /* Optional. */ }
    saveHandoff(null);
    return value;
  }
  // 장기계약 시뮬레이션 화면(#v-forecast)은 이 탭에 있는 동안만 원가 화면 안으로 옮기고, 떠나면 원래 자리로 돌려놓는다.
  let lastMode = null, previousMode = null;
  const forecastView = document.getElementById('v-forecast');
  const forecastHome = forecastView && { parent: forecastView.parentNode, next: forecastView.nextSibling };
  function restoreForecastView() {
    if (!forecastView || forecastView.parentNode === forecastHome.parent) return;
    forecastHome.parent.insertBefore(forecastView, forecastHome.next?.parentNode === forecastHome.parent ? forecastHome.next : null);
    forecastView.hidden = true;
  }
  window.addEventListener('hashchange', () => { if (!/^#cost\/forecast$/.test(location.hash)) restoreForecastView(); });
  // 원가 화면을 떠났다 돌아오면 '이전 단계에서 넘어옴'으로 보지 않는다.
  window.addEventListener('hashchange', () => { if (!/^#cost(?:\/|$)/.test(location.hash)) lastMode = null; });
  // 이전 장기계약 시뮬레이션 주소는 원가·제안가의 탭으로 보낸다.
  if (typeof RENDER.forecast === 'function') RENDER.forecast = () => { location.replace('#cost/forecast'); };
  const syncPageStyle = () => {
    document.body.classList.toggle('cost-workbench', /^#cost(?:\/|$)/.test(location.hash));
    document.body.classList.toggle('invoice-analysis', /^#cost(?:\/|$)/.test(location.hash) && !/^#cost\/(simulation|manual|datacenter|forecast)$/.test(location.hash));
    document.body.classList.toggle('contract-forecast', /^#cost\/forecast$/.test(location.hash));
    document.body.classList.toggle('lease-simulation', /^#cost\/(simulation|manual|datacenter|forecast)$/.test(location.hash));
  };
  window.addEventListener('hashchange', syncPageStyle);
  syncPageStyle();
  const current = () => {
    const m = location.hash.split('/')[1];
    if (m === 'forecast') return 'forecast';
    return ['manual', 'datacenter', 'simulation'].includes(m) ? 'simulation' : 'agent';
  };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function tabBar() {
    let bar = document.getElementById('costTabs');
    if (!bar) {
      bar = document.createElement('nav');
      bar.id = 'costTabs';
      bar.className = 'cost-tabs';
      bar.setAttribute('aria-label', '원가 작업 선택');
      const view = document.getElementById('v-cost');
      view.parentNode.insertBefore(bar, view);
      window.addEventListener('hashchange', () => { bar.hidden = !location.hash.startsWith('#cost'); });
    }
    const view = document.getElementById('v-cost');
    view.before(bar);
    const now = current();
    bar.hidden = false;
    bar.innerHTML = `<div class="cost-tabs-in" role="tablist">${TABS.map(t => `<a role="tab" href="#cost${t.id === 'agent' ? '' : '/' + t.id}" aria-selected="${t.id === now}" ${t.id === now ? 'aria-current="page"' : ''}>
      <span class="ct-title">${esc(t.title)}</span></a>`).join('')}</div>`;
  }

  function mountCostPage({ pageClass, label, title, emphasis, description, hostId, loading }) {
    const view = document.getElementById('v-cost');
    view.innerHTML = `<div class="${pageClass} cp-page">
      <header class="cp-hero">
        <span class="banner-label">${esc(label)}</span>
        <h1>${esc(title)} <em>${esc(emphasis)}</em></h1>
        <p>${esc(description)}</p>
      </header>
      <div id="${hostId}"><p role="status">${esc(loading)}</p></div>
    </div>`;
    view.querySelector('.cp-hero').after(document.getElementById('costTabs'));
    return document.getElementById(hostId);
  }

  async function renderAgent(ticket) {
    calculatorFrame('원가·제안가', '청구 내역과 운영 조건을 바탕으로 GPU 서비스의 판매가격을 검토합니다.');
    const host = mountCostPage({
      pageClass: 'invoice-page', label: '청구 원가 분석', title: '청구서 분석 ·', emphasis: '원가 검토',
      description: '청구 내역을 확인하고 GPU 원가와 판매가격의 근거를 정리합니다.',
      hostId: 'costAgentHost', loading: '청구서 분석을 불러오고 있습니다.'
    });
    const { mountAgentWorkspace } = await import('/static/cost-agent-ui.mjs?v=flow1204b');
    if (ticket !== revision || state.view !== 'cost' || current() !== 'agent') return;
    let models = [];
    try { models = (await api('/api/v1/catalog'))?.result?.models || []; } catch { /* 모델 목록 없이도 시작 가능 */ }
    if (ticket !== revision || state.view !== 'cost' || current() !== 'agent') return;
    mountAgentWorkspace({
      host, models,
      onResult(result, basis) {
        window.GpuContractQuote?.acceptCost(result);
        saveReport(basis);
        if (state.view === 'cost' && current() === 'simulation') RENDER.cost();
      },
      onInvalidate() {
        saveReport(null);
        window.GpuContractQuote?.invalidateCost();
      },
      onReviewSensitivity(basis) {
        saveReport(basis);
        location.hash = '#cost/simulation';
      }
    });
  }

  async function renderSimulation(ticket) {
    const description = '청구서 보고서의 제안가로 과금 가동률별 손익을 확인합니다.';
    calculatorFrame('제안가 × 수익성 분석', description);
    const host = mountCostPage({
      pageClass: 'simulation-page', label: '제안가 검토', title: '제안가 ×', emphasis: '수익성 분석', description,
      hostId: 'reportSensitivityHost', loading: '민감도와 히트맵을 불러오고 있습니다.'
    });
    try {
      const [{ mountReportSensitivity }, { missingReportDetails, normalizeReportBasis, reportBasis, reportSessionIdFromLink, sameReportBasis }] = await Promise.all([
        import('/static/gpuaas-simulator/report-sensitivity-ui.mjs?v=flow1204'),
        import('/static/gpuaas-simulator/report-sensitivity.mjs?v=term-basis1204')
      ]);
      if (ticket !== revision || state.view !== 'cost' || current() !== 'simulation') return;
      const initial = normalizeReportBasis(report);
      async function restoreDetails(sessionId) {
        const response = await fetch('/agent/v1/agent/sessions/' + encodeURIComponent(sessionId), { cache: 'no-store' });
        if (!response.ok) throw new Error('원본 완료 보고서를 불러오지 못했습니다. 보고서 링크를 확인해 주세요.');
        const basis = reportBasis(await response.json());
        if (!sameReportBasis(initial, basis)) throw new Error('현재 표에 적용한 보고서와 조건이 다릅니다.');
        if (missingReportDetails(basis)) throw new Error('완료 보고서에 연간 운영비 또는 감가상각비가 확인되지 않습니다.');
        if (ticket === revision && state.view === 'cost' && current() === 'simulation') saveReport(basis);
        return basis;
      }
      let applied = initial;
      if (missingReportDetails(initial) && initial.sessionId) {
        try { applied = await restoreDetails(initial.sessionId); } catch { /* The user can recover from an original report link. */ }
        if (ticket !== revision || state.view !== 'cost' || current() !== 'simulation') return;
      }
      mountReportSensitivity(host, applied, async (link) => {
        const sessionId = reportSessionIdFromLink(link, location.origin);
        if (!sessionId) throw new Error('이 사이트의 보고서 PDF 또는 엑셀 링크를 입력해 주세요.');
        return restoreDetails(sessionId);
      }, {
        onSimulate(handoff) {
          saveHandoff(handoff);
          location.hash = '#cost/forecast';
        }
      });
    } catch (error) {
      if (ticket !== revision || current() !== 'simulation') return;
      (host.shadowRoot || host).textContent = '시뮬레이터를 불러오지 못했습니다. ' + error.message;
    }
  }

  function renderForecast(ticket) {
    const description = '계약 기간 동안 시장 단가가 움직이는 범위에서 제안가가 어느 수준인지 확인합니다.';
    const host = mountCostPage({
      pageClass: 'forecast-page', label: '장기계약 검토', title: '장기계약 ·', emphasis: '가격 변동 시뮬레이션', description,
      hostId: 'costForecastHost', loading: '장기계약 시뮬레이션을 불러오고 있습니다.'
    });
    if (!forecastView || !window.GpuContractScenario) {
      host.textContent = '장기계약 시뮬레이션을 불러오지 못했습니다. 새로고침해 주세요.';
      return;
    }
    if (ticket !== revision) return;
    host.replaceChildren(forecastView);
    forecastView.hidden = false;
    const handoff = takeHandoff();
    // 이전 단계(제안가 × 수익성 분석)에서 넘어오면 — 다음 단계 버튼이든 탭이든 — 사용 방법 안내부터 연다.
    const fromFlow = (handoff && window.GpuContractScenario.apply(handoff)) || previousMode === 'simulation';
    if (fromFlow) window.GpuContractScenario.guide?.();
    window.GpuContractScenario.render();
    calculatorFrame('장기계약 시뮬레이션', description);
  }

  RENDER.cost = async () => {
    const ticket = ++revision;
    tabBar();
    const m = current();
    previousMode = lastMode; lastMode = m;
    const view = document.getElementById('v-cost');
    if (view) { view.onclick = null; view.oninput = null; view.onkeydown = null; }   // 에이전트 화면의 이벤트를 다른 탭에 남기지 않는다
    if (m !== 'forecast') restoreForecastView();
    if (m === 'simulation') return renderSimulation(ticket);
    if (m === 'forecast') return renderForecast(ticket);
    return renderAgent(ticket);
  };
})();
