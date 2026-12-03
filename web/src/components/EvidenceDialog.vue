<script setup>
import { nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { enterPage } from '../directives/workspaceMotion.js';
import OfferEvidence from './evidence/OfferEvidence.vue';
import ObservationEvidence from './evidence/ObservationEvidence.vue';
import { closeEvidence, evidence, restoreEvidenceFocus, retryEvidence } from '../stores/evidence.js';

const dialog = ref(null);
const route = useRoute();
watch(() => route.fullPath, () => { if (evidence.open) closeEvidence(); });
watch(() => evidence.open, async () => {
  await nextTick();
  const el = dialog.value;
  if (!el) return;
  if (evidence.open && !el.open) {
    el.showModal();
    enterPage(el);
  }
  if (!evidence.open && el.open) el.close();
});
watch(() => evidence.data, async () => {
  await nextTick();
  if (dialog.value) dialog.value.scrollTop = 0;
});

function onBackdrop(event) {
  if (event.target !== dialog.value) return;
  const rect = dialog.value.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeEvidence();
}
</script>

<template>
  <dialog id="evidenceDialog" ref="dialog" class="evidence-dialog mv-dialog" aria-labelledby="evidenceTitle" @click="onBackdrop" @cancel.prevent="closeEvidence" @close="restoreEvidenceFocus">
    <div class="evidence-head">
      <span class="eyebrow">가격 상세·출처</span>
      <button id="evidenceClose" class="btn" type="button" aria-label="근거 닫기" @click="closeEvidence">✕</button>
    </div>
    <div id="evidenceBody">
      <div v-if="evidence.loading || evidence.error" class="mv">
        <h2 id="evidenceTitle">{{ evidence.kind === 'offer' ? '상품 상세·가격 근거' : '가격 관측 근거' }}</h2>
        <p v-if="evidence.loading" role="status">{{ evidence.kind === 'offer' ? '상품을 불러오는 중입니다.' : '근거 조회 중입니다.' }}</p>
        <template v-else>
          <p role="alert">{{ evidence.error }}</p>
          <button id="mvOfferRetry" class="mv-btn" type="button" @click="retryEvidence">다시 불러오기</button>
        </template>
      </div>
      <OfferEvidence v-else-if="evidence.data && evidence.kind === 'offer'" :data="evidence.data" />
      <ObservationEvidence v-else-if="evidence.data" :key="evidence.data.observationId" :data="evidence.data" />
    </div>
  </dialog>
</template>
