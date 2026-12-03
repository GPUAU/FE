/* Discovery is the entry point; model details contain the comparison tools. */
(() => {
  'use strict';
  const shell=document.createElement('section');
  shell.id='gpuExplorer';
  shell.setAttribute('aria-label','GPU 모델·사업자 탐색');
  shell.innerHTML=`<header class="gx-hero"><span class="banner-label">GPU 상품 탐색</span><h1>GPU 모델<span>·</span>사업자 탐색</h1><p>GPU 모델이나 사업자를 선택하면 상품 구성과 국가별 가격을 함께 확인할 수 있습니다.</p></header>`;
  document.getElementById('content').prepend(shell);
  function sync(){
    const [view,kind]=location.hash.slice(1).split('/');
    const active=view==='catalog';
    const detail=kind==='gpu'||kind==='provider';
    shell.hidden=!active || kind==='gpu';
    document.body.classList.toggle('gpu-explorer',active);
    document.body.classList.toggle('gpu-explorer-detail',active&&detail);
  }
  // Selecting the current menu item does not emit hashchange.
  const banner = shell.querySelector('.gx-hero');
  document.getElementById('workspaceSidebar')?.addEventListener('click', event => {
    if (location.hash !== '#catalog' || !event.target.closest('[data-ws-route="catalog"]')) return;
    const entrance = banner.getAnimations().find(animation => animation.animationName === 'catalog-banner-enter');
    if (entrance) entrance.currentTime = 0;
  });
  window.addEventListener('hashchange',sync);sync();
})();
