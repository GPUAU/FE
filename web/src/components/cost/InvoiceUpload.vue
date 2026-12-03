<script setup>
import { ref } from 'vue';
import { checkUpload, fileLabel } from '../../lib/invoice.js';
defineProps({ error: String });
const emit = defineEmits(['start', 'select']);
const picker = ref(null);
const files = ref([]);
const validation = ref('');
const over = ref(false);
function choose(list) {
  const selected = Array.from(list || []);
  if (!selected.length) return;
  emit('select');
  validation.value = checkUpload(selected) || '';
  files.value = validation.value ? [] : selected;
}
</script>
<template>
  <section class="ca ca-start" aria-label="원가 에이전트 시작">
    <div class="ca-start-card">
      <header class="ca-section-head">
        <div>
          <p class="ca-eyebrow">청구서 기반 산정</p>
          <h2>청구서 등록</h2>
          <p class="ca-desc">임차료·전력비 등 청구 내역을 바탕으로 원가와 제안가를 계산합니다.</p>
        </div>
        <span class="ca-stage-label">새 분석</span>
      </header>
      <label
        class="ca-drop"
        :class="{ 'is-over': over, 'has-file': files.length }"
        data-ca-drop
        @dragenter.prevent="over = true"
        @dragover.prevent="over = true"
        @dragleave.prevent="over = false"
        @drop.prevent="
          over = false;
          choose($event.dataTransfer.files);
        "
        @keydown.enter.self.prevent="picker.click()"
        @keydown.space.self.prevent="picker.click()"
        tabindex="0"
        role="button"
        aria-label="청구서 파일 선택"
      >
        <input
          type="file"
          accept=".xlsx,.csv,.pdf"
          ref="picker"
          data-ca-file
          multiple
          hidden
          @change="choose($event.target.files)"
        />
        <span class="ca-document" aria-hidden="true"
          ><svg viewBox="0 0 48 56" fill="none">
            <path d="M8 2h22l12 12v38a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
            <path d="M30 2v12h12M15 25h18M15 32h18M15 39h10" /></svg
        ></span>
        <strong>청구서·부서 문서를 여기에 놓으세요</strong>
        <span class="ca-upload-sub">또는 <span class="ca-file-action">파일 선택</span></span>
        <small
          >XLSX, CSV, PDF (스캔본은 서버 안에서 OCR) · 파일당 최대 5MB · 여러 개를 함께 올리면 원가 기준표로
          합칩니다</small
        >
        <span class="ca-file" data-ca-filename aria-live="polite">{{
          files.length ? '선택됨 · ' + fileLabel(files) : ''
        }}</span>
      </label>
      <div class="ca-start-footer">
        <span>{{
          files.length > 1
            ? '문서 ' + files.length + '개를 원가 기준표로 합쳐 분석할 준비가 되었습니다.'
            : files.length
              ? '등록한 청구서를 분석할 준비가 되었습니다.'
              : '파일 등록 후 분석을 시작할 수 있습니다.'
        }}</span
        ><button
          type="button"
          class="ca-btn ca-btn-primary"
          data-ca-start
          :disabled="!files.length"
          @click="$emit('start', files)"
        >
          청구서 분석 시작 <span aria-hidden="true">→</span>
        </button>
      </div>
      <div class="ca-error" data-ca-error role="alert">{{ validation || error }}</div>
    </div>
    <aside class="ca-start-aside" aria-label="산정 안내">
      <div class="ca-aside-heading">
        <span class="ca-aside-rule"></span>
        <p>분석 후 확인할 내용</p>
      </div>
      <dl class="ca-deliverables">
        <div>
          <dt><span>01</span>항목별 원가</dt>
          <dd>청구 항목 분류, 총액 대조와 누락 비용 확인</dd>
        </div>
        <div>
          <dt><span>02</span>제안가와 시장 비교</dt>
          <dd>운영 조건과 목표 마진을 반영한 가격 검토</dd>
        </div>
        <div>
          <dt><span>03</span>계약 기간별 가격</dt>
          <dd>3년·5년 계약 조건에 따른 제안가 비교</dd>
        </div>
      </dl>
      <div class="ca-report-note">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h8" />
        </svg>
        <div>
          <strong>견적 근거서</strong>
          <p>계산 가정과 검토 기록을<br />엑셀 파일로 내려받습니다.</p>
        </div>
        <span>XLSX</span>
      </div>
      <details class="ca-data-note">
        <summary>청구서 데이터는 어떻게 처리되나요?</summary>
        <p>금액·숫자·식별자는 가리고 항목명만 AI에 보냅니다. 원가 계산은 내부 원가 서버가 합니다.</p>
      </details>
    </aside>
  </section>
</template>
