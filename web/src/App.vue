<script setup>
// 화면 틀: 머리글(로고·환율·에이전트), 업무 메뉴, 본문, 바닥글. 기존 index-erd.html 의 보이는 부분과 같다.
import { watch } from 'vue';
import { useRoute } from 'vue-router';
import AgentLauncher from './components/AgentLauncher.vue';
import EvidenceDialog from './components/EvidenceDialog.vue';
import HeaderFx from './components/HeaderFx.vue';
import WorkspaceSidebar from './components/WorkspaceSidebar.vue';
import { menuState, toggleMenu } from './stores/menu.js';

const route = useRoute();
// 기존 CSS는 body 클래스로 화면별 모양을 바꾼다. 화면이 바뀔 때 같은 클래스를 붙인다.
const base = ['has-header-fx', 'workspace-sidebar', 'sk-ui-ready'];
let applied = [];
watch(() => route.matched, () => {
  const meta = route.meta || {};
  const next = [...base, ...(meta.market === false ? [] : ['market-v4']), ...(meta.body || [])];
  if (route.name === 'catalog' && ['gpu', 'provider'].includes(route.params.rest?.[0])) next.push('gpu-explorer-detail');
  applied.filter(name => !next.includes(name)).forEach(name => document.body.classList.remove(name));
  next.forEach(name => document.body.classList.add(name));
  applied = next;
  document.body.dataset.page = route.path.split('/')[1] || 'home';
}, { immediate: true });
watch(() => route.params.rest, () => {
  document.body.classList.toggle('gpu-explorer-detail', route.name === 'catalog' && ['gpu', 'provider'].includes(route.params.rest?.[0]));
});
</script>

<template>
  <a class="skip-link" href="#content" @click.prevent="$refs.content.focus()">본문으로 건너뛰기</a>
  <header class="gnb">
    <div class="wrap gnb-in">
      <button id="workspaceMenuToggle" type="button" aria-controls="workspaceSidebar" :aria-expanded="String(menuState.open)" @click="toggleMenu">☰ 메뉴</button>
      <a class="logo" href="#/home" aria-label="홈"><img src="/static/img/skt-logo.png" alt="SK telecom"></a>
      <HeaderFx />
      <AgentLauncher />
    </div>
  </header>
  <div v-if="route.meta.band" id="band" class="band">
    <div class="wrap band-in">
      <!-- 기존 띠의 첫 칸(빈 칸). 기존 CSS가 좁은 화면에서 '.band-in > div:first-child'를 숨기므로 자리를 맞춘다. -->
      <div></div>
      <div class="band-title">
        <p id="pageEyebrow" class="page-eyebrow">{{ route.meta.band[0] }}</p>
        <h1 id="pageTitle">{{ route.meta.band[1] }}</h1>
        <p id="pageDesc">{{ route.meta.band[2] }}</p>
      </div>
    </div>
  </div>
  <div id="layout" class="wrap layout">
    <main id="content" ref="content" class="content" tabindex="-1">
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="route.name" />
      </RouterView>
    </main>
  </div>
  <footer class="app-footer wrap">SKALA · GPU Market Intelligence</footer>
  <WorkspaceSidebar />
  <EvidenceDialog />
</template>
