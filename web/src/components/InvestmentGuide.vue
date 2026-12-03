<script setup>
import { ref } from 'vue';
import { marketSnapshot } from '../lib/market-data.js';
import { enterPage } from '../directives/workspaceMotion.js';
import { kstTime } from '../lib/format.js';

defineProps({ showCollection: Boolean });
const dialog = ref(null);
const trigger = ref(null);
const collection = ref('');
const loading = ref(false);
function openGuide() {
  dialog.value.showModal();
  enterPage(dialog.value);
}
async function showCollectionInfo(event) {
  if (!event.currentTarget.open || loading.value || collection.value) return;
  loading.value = true;
  try {
    const { comparison } = await marketSnapshot();
    const rows = comparison.candidates;
    const timestamp = rows.reduce((max, row) => Math.max(max, Date.parse(row.collected_at) || 0), 0);
    collection.value = '저장된 가격 오퍼 ' + rows.length + '개 · 최근 수집 ' + (timestamp ? kstTime(new Date(timestamp).toISOString()) : '시각 미확인');
  } catch {
    collection.value = '수집 정보를 불러오지 못했습니다.';
  } finally { loading.value = false; }
}
</script>
<template>
  <details v-if="showCollection" class="page-data" @toggle="showCollectionInfo">
    <summary>수집 정보 <span>⌄</span></summary><p role="status">{{ collection || '수집 정보 조회 중…' }}</p>
  </details>
  <button id="portalGuideButton" ref="trigger" type="button" class="portal-guide-button" aria-haspopup="dialog" @click="openGuide">
    <span class="bi-icon" style="--bi:url('/static/icons/info-circle.svg')" aria-hidden="true"></span>비교 기준 가이드
  </button>
  <Teleport to="body">
    <dialog id="portalGuideDialog" ref="dialog" class="portal-dialog" aria-labelledby="portalGuideTitle" @close="trigger?.focus()" @click.self="dialog.close()">
      <div class="portal-dialog-head"><div><p class="eyebrow">A GUIDE TO BETTER COMPARISONS</p><h2 id="portalGuideTitle">가격 비교, 세 가지만 확인하세요.</h2></div><button type="button" aria-label="비교 가이드 닫기" @click="dialog.close()">✕</button></div>
      <div class="portal-guide-body">
        <p>숫자를 비교하기 전에 조건과 수집 시점을 맞추면,<br>더 신뢰할 수 있는 판단으로 이어집니다.</p>
        <ol class="portal-guide-steps">
          <li><span>01</span><div><h3>비교 조건을 맞추세요.</h3><p>같은 GPU 모델이어도 GPU 수·메모리·지역·지원 조건이 다를 수 있습니다. 온디맨드, 스팟, 약정 가격을 구분해 선택하세요.</p></div></li>
          <li><span>02</span><div><h3>단위와 표본을 함께 읽으세요.</h3><p>환산 단가는 GPU 1장·1시간 기준입니다. GPU당 원본 가격은 GPU 수로 다시 나누지 않습니다. 사업자가 적으면 시장 대표가격으로 보기 어렵습니다.</p></div></li>
          <li><span>03</span><div><h3>‘근거 보기’에서 원문을 확인하세요.</h3><p>원본 금액·환산식·환율과 수집 시각을 확인하세요. 오래된 관측값은 현재 견적과 다를 수 있으며, 수집 실패의 직전 값은 유효 가격 통계에서 제외합니다.</p></div></li>
        </ol>
        <div class="portal-guide-note">가격 비교는 공개 피드의 관측값입니다. GPU당 단가와 실제 상품의 GPU 수를 구분하세요. 원가·사업성 결과는 별도 입력 가정에 따른 계산값입니다.</div>
      </div>
    </dialog>
  </Teleport>
</template>
