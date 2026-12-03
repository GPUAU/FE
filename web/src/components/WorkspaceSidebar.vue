<script setup>
// 업무 메뉴 (기존 workspace-sidebar.js). 모바일에서는 머리글의 ☰ 버튼으로 연다.
import { computed, onBeforeUnmount, onMounted, reactive, watch } from 'vue';
import { useRoute } from 'vue-router';
import { menuState, closeMenu } from '../stores/menu.js';

const groups = [
  { name: '시세 분석', icon: 'bar-chart-line', items: [['catalog', 'GPU 탐색·가격 비교'], ['dashboard', '사업자 비교'], ['trend', '가격 이력']] },
  { name: '원가·견적 분석', icon: 'calculator', items: [['cost', '원가·제안가'], ['discounts', '계약 할인·견적']] },
];
const route = useRoute();
const emit = defineEmits(['reselect']);
function onMenuClick(event) {
  const link = event.target.closest('a');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (route.path === '/' + link.dataset.wsRoute) emit('reselect');
  closeMenu();
}
const open = reactive(groups.map((_, index) => index === 0));
const current = computed(() => {
  const view = route.path.split('/')[1] || 'home';
  return view === 'compare' ? 'catalog' : view;
});
watch(current, view => {
  groups.forEach((group, index) => { if (group.items.some(([id]) => id === view)) open[index] = true; });
  closeMenu();
}, { immediate: true });

const onKey = event => { if (event.key === 'Escape' && menuState.open) closeMenu(true); };
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
const icon = name => `/static/icons/${name}.svg`;
</script>

<template>
  <aside id="workspaceSidebar" aria-label="업무 메뉴" @click="onMenuClick">
    <span class="ws-caption">업무 메뉴</span>
    <a class="ws-home" href="#/home" data-ws-route="home" :aria-current="current === 'home' ? 'page' : null"><img :src="icon('grid-3x3-gap')" alt="" width="18" height="18">홈</a>
    <nav aria-label="전체 업무">
      <details v-for="(group, index) in groups" :key="group.name" class="ws-group" :open="open[index]" @toggle="event => open[index] = event.target.open">
        <summary><img :src="icon(group.icon)" alt="" width="18" height="18"><span>{{ group.name }}</span></summary>
        <a v-for="[id, title] in group.items" :key="id" :href="'#/' + id" :data-ws-route="id" :aria-current="current === id ? 'page' : null">{{ title }}</a>
      </details>
      <a class="ws-home" href="#/agent" data-ws-route="agent" :aria-current="current === 'agent' ? 'page' : null"><img :src="icon('chat-square-text')" alt="" width="18" height="18">Pricing Copilot</a>
    </nav>
  </aside>
  <button id="workspaceMenuBackdrop" type="button" aria-label="메뉴 닫기" tabindex="-1" @click="closeMenu(true)"></button>
</template>
