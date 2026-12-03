// Page content and the Copilot banner animate independently of the persistent navigation.
export function enterPage(element) {
  if (!element?.animate) return;
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (preference.matches) return;
  element.getAnimations().find(active => active.id === 'workspace-enter')?.cancel();
  const animation = element.animate([
    { opacity: 0, transform: 'translateY(16px)' },
    { opacity: 1, transform: 'translateY(0px)' },
  ], { id: 'workspace-enter', duration: 460, easing: 'cubic-bezier(.22,1,.36,1)' });
  const cancel = () => { if (preference.matches) animation.cancel(); };
  const cleanup = () => preference.removeEventListener('change', cancel);
  preference.addEventListener('change', cancel);
  animation.finished.then(cleanup, cleanup);
}

// The photo fade belongs to the banner, while the page fade belongs to the view.
// Rewind only entrance animations so charts, open forms and photo panning keep their state.
const bannerAnimations = new Set(['market-photo-reveal', 'catalog-banner-enter', 'hc-intro', 'hc-scroll']);
export function replayPageBanner(content) {
  if (!content || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const elements = content.querySelectorAll(':scope > .view, #gpuExplorer > .gx-hero, .hc-hero-image, .hc-scroll-line');
  for (const element of elements) {
    const animations = element.getAnimations({ subtree: element.matches('.hc-scroll-line') });
    for (const animation of animations) {
      if (bannerAnimations.has(animation.animationName)) animation.currentTime = 0;
    }
  }
  const section = content.querySelector('#v-cost .cp-hero, #v-catalog .cp-hero');
  if (section) observer?.observe(section);
}

// Observe sections when their Vue component mounts, including sections added after a data request.
let observer;
function stopSection(element) {
  element.classList.remove('polish-enter');
  element.style.removeProperty('--polish-delay');
  element.removeEventListener('animationend', finishSection);
  element.removeEventListener('animationcancel', finishSection);
  element.removeEventListener('focusin', focusSection);
}
function finishSection(event) {
  if (event.target === event.currentTarget && event.animationName === 'corporate-enter') stopSection(event.currentTarget);
}
function focusSection(event) { stopSection(event.currentTarget); }
function onIntersections(entries) {
  let visible = 0;
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const element = entry.target;
    observer.unobserve(element);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || element.contains(document.activeElement)) continue;
    element.style.setProperty('--polish-delay', Math.min(visible++, 2) * 45 + 'ms');
    element.addEventListener('animationend', finishSection);
    element.addEventListener('animationcancel', finishSection);
    element.addEventListener('focusin', focusSection);
    element.classList.add('polish-enter');
  }
}

export const vSectionEnter = {
  mounted(element) {
    if (!window.IntersectionObserver || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    observer ??= new IntersectionObserver(onIntersections, { threshold: 0.06 });
    observer.observe(element);
  },
  beforeUnmount(element) {
    observer?.unobserve(element);
    stopSection(element);
  },
};
