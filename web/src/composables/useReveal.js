// 홈 화면 스크롤 등장 효과 (기존 home-overview.js animateHomeOverview). 동작 줄이기 설정이면 바로 보여 준다.
const TARGETS = '.hc-hero-copy, .hc-find-heading, .hc-gateway-heading, .hc-gateway-card, .hc-hero-foot, .ho-search, .ho-shortcuts, .ho-statbar, .ho-section-heading, .ho-section-description, .ho-gpu-card, .ho-tool, .ho-provider, .ho-business, .ho-trust > div, .ho-footer';

export function useReveal() {
  let cleanup = () => {};
  function reveal(root) {
    cleanup();
    if (!root) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches || !('IntersectionObserver' in window)) return;
    const targets = [...root.querySelectorAll(TARGETS)];
    const columns = matchMedia('(max-width:650px)').matches ? 2 : 3;
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('ho-in');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -28px 0px' });
    targets.forEach(element => {
      let delay = 0;
      if (element.matches('.ho-gpu-card, .ho-tool, .ho-provider')) {
        const siblings = [...element.parentElement.children];
        const count = element.matches('.ho-provider') ? (columns === 2 ? 1 : 2) : element.matches('.ho-tool') && columns === 2 ? 1 : columns;
        delay = siblings.indexOf(element) % count * 95;
      } else if (element.parentElement.matches('.ho-hero')) {
        delay = Math.min([...element.parentElement.children].indexOf(element), 4) * 65;
      }
      element.style.setProperty('--ho-delay', delay + 'ms');
      element.classList.add('ho-reveal');
      observer.observe(element);
    });
    // 키보드로 이동할 때 보이지 않는 요소에 초점이 가지 않게 한다.
    const onFocus = event => {
      const element = event.target.closest('.ho-reveal');
      if (element) { element.style.setProperty('--ho-delay', '0ms'); element.classList.add('ho-in'); observer.unobserve(element); }
    };
    const revealAll = () => { observer.disconnect(); targets.forEach(element => element.classList.add('ho-in')); };
    const onPreference = () => { if (reduced.matches) revealAll(); };
    root.addEventListener('focusin', onFocus);
    reduced.addEventListener('change', onPreference);
    cleanup = () => {
      revealAll();
      root.removeEventListener('focusin', onFocus);
      reduced.removeEventListener('change', onPreference);
    };
  }
  return { reveal, cleanup: () => cleanup() };
}
