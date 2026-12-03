<script setup>
import { computed } from 'vue';
import { reportPdfUrl, reportUrl, resetLabel, STEP_TITLES, usd } from '../../lib/invoice.js';
import {
  fxBasis, marketGap, num, priceFigures, priceFormula, shownReason,
  signedUsd, signedWon, verdictOf, won,
} from '../../lib/invoice-report.js';
import { reportBasis } from '../../lib/report-sensitivity.js';
import InvoiceSheet from './InvoiceSheet.vue';
import InvoiceReviewLog from './InvoiceReviewLog.vue';

const props = defineProps({ session: { type: Object, required: true } });
defineEmits(['reset', 'sensitivity']);
const figures = computed(() => priceFigures(props.session));
const verdict = computed(() => verdictOf(props.session));
const market = computed(() => props.session.market);
const gap = computed(() => marketGap(market.value, num(props.session.simulation?.candidatePrice)));
const exchange = computed(() => fxBasis(props.session.assumptions));
const formulas = computed(() => priceFormula(props.session));
const basis = computed(() => {
  const a = props.session.assumptions || {};
  const util = num(a.utilization) ?? num(props.session.simulation?.appliedAssumptions?.utilization);
  return [
    a.model_name && [a.model_name, a.gpu_count && a.gpu_count + '장'].filter(Boolean).join(' '),
    util != null && '가동률 ' + Math.round(util * 100) + '%',
  ].filter(Boolean).join(' · ');
});
const losses = computed(() => figures.value.rows.filter(row => row.diff != null && row.diff < 0)
  .map(row => row.label + '가 원가보다 ' + usd(Math.abs(row.diff)) + (row.diffWon != null ? '(' + won(Math.abs(row.diffWon)) + ')' : '') + ' 낮습니다'));
const marketPosition = value => {
  const m = market.value;
  const low = Math.min(m.min, m.candidate ?? m.min) * 0.9;
  const high = Math.max(m.max, m.candidate ?? m.max) * 1.05;
  return high > low ? Math.max(0, Math.min(100, 100 * (value - low) / (high - low))).toFixed(1) + '%' : '50%';
};
const ticks = [['min', '최저'], ['median', '중앙'], ['max', '최고']];
const steps = ['청구서 분석', '제안가 × 수익성 분석', '장기계약 시뮬레이션'];
</script>

<template>
  <div class="ca-card ca-result">
    <header class="ca-result-head">
      <div class="ca-head-top">
        <div class="ca-price">
          <h3><span>GPU·시간당 제안가</span><strong>{{ usd(figures.price) }}</strong><em v-if="figures.priceWon != null">{{ won(figures.priceWon) }}</em></h3>
          <p v-if="basis" class="ca-price-basis">{{ basis }} 기준</p>
        </div>
        <div v-if="verdict" class="ca-checks" :data-level="verdict.tone" aria-label="승인 검토 판정">
          <span class="ca-checks-k">승인 검토</span><b class="ca-verdict-word">{{ verdict.ap.verdict }}</b>
          <span class="ca-checks-count">{{ verdict.fs.length ? '확인할 점 ' + verdict.fs.length + '개' : '확인할 점 없음' }}<template v-if="verdict.tally"> · {{ verdict.tally }}</template></span>
        </div>
      </div>
      <dl class="ca-figures">
        <div><dt>시간당 원가</dt><dd>{{ usd(figures.cost) }}<small v-if="figures.costWon != null">{{ won(figures.costWon) }}</small></dd></div>
        <div><dt>마진</dt><dd>{{ usd(figures.margin) }}<small v-if="figures.marginWon != null">{{ won(figures.marginWon) }}</small></dd></div>
        <div><dt>매출 대비 마진율</dt><dd>{{ figures.marginRate != null ? figures.marginRate + '%' : '—' }}</dd></div>
        <div :data-tone="gap?.tone || null"><dt>시장 공개가격 대비</dt><dd>{{ gap?.value || '—' }}<small>{{ gap?.note || '비교할 공개 가격 없음' }}</small></dd></div>
      </dl>
      <section v-if="verdict && (verdict.fs.length || verdict.note)" class="ca-findings" aria-label="확인할 점">
        <table v-if="verdict.fs.length"><thead><tr><th scope="col">등급</th><th scope="col">확인할 점</th><th scope="col">관련 단계</th></tr></thead>
          <tbody><tr v-for="(finding, i) in verdict.fs" :key="i" :data-level="finding.level === '재검토' ? 'high' : 'mid'">
            <td><span class="ca-lv" :data-level="finding.level === '재검토' ? 'high' : 'mid'">{{ finding.level }}</span></td>
            <td>{{ finding.message }}<small v-if="shownReason(finding)">진행 사유: {{ finding.reason }}</small></td>
            <td>{{ STEP_TITLES[finding.fix_step] || finding.fix_step || '—' }}</td>
          </tr></tbody>
        </table>
        <p v-if="verdict.note" class="ca-checks-note">{{ verdict.note }}</p>
      </section>
      <dl class="ca-formula">
        <dt>산식</dt><dd v-for="line in formulas" :key="line">{{ line }}</dd>
        <template v-if="exchange"><dt>환율 기준</dt><dd><b>{{ exchange.value }}</b><template v-if="exchange.source"> · {{ exchange.source }}</template><small v-if="exchange.ext">{{ exchange.ext }}</small></dd></template>
      </dl>
    </header>
    <h4>계약 기간별 가격</h4>
    <p v-if="losses.length" class="ca-loss-note" role="alert">{{ losses.join(', ') }}. 이 가격으로 팔면 GPU·시간마다 손실이 납니다.</p>
    <table class="ca-terms">
      <thead><tr><th scope="col">구분</th><th scope="col">할인</th><th scope="col" class="ca-num">GPU·시간당 가격</th><th scope="col" class="ca-num">원가 대비</th></tr></thead>
      <tbody><tr v-for="row in figures.rows" :key="row.label" :data-loss="row.diff != null && row.diff < 0 ? '' : null">
        <th scope="row">{{ row.label }}</th><td>{{ row.discount != null ? Math.round(row.discount * 100) + '%' : '—' }}</td>
        <td class="ca-num">{{ usd(row.usd) }}<em v-if="row.won != null">{{ won(row.won) }}</em></td>
        <td class="ca-num">{{ signedUsd(row.diff) }}<small v-if="row.diff != null && row.diff < 0">원가 미달</small><em v-if="row.diffWon != null">{{ signedWon(row.diffWon) }}</em></td>
      </tr></tbody>
    </table>
    <h4>시장에서의 위치</h4>
    <div v-if="market?.count && market.min != null" class="ca-market" aria-label="시장 가격 위치">
      <div class="ca-track"><span class="ca-range" :style="{ left: marketPosition(market.min), width: 'calc(' + marketPosition(market.max) + ' - ' + marketPosition(market.min) + ')' }"></span>
        <span v-for="[key, label] in ticks" :key="key" class="ca-tick" :class="{ 'ca-tick-mid': key === 'median' }" :style="{ left: marketPosition(market[key]) }"><small>{{ label }} {{ usd(market[key]) }}</small></span>
        <span v-if="market.candidate != null" class="ca-me" :style="{ left: marketPosition(market.candidate) }"><b>제안가 {{ usd(market.candidate) }}</b></span>
      </div><p class="ca-desc">{{ market.position }} · 공개가격 {{ market.count }}개 · 사업자 {{ market.providers }}곳 기준 (사업자별 대표값)</p>
    </div>
    <p v-else class="ca-desc">비교할 공개 가격이 없습니다.</p>
    <InvoiceSheet :session="session" />
    <InvoiceReviewLog :session="session" />
    <div class="ca-actions">
      <a v-if="session.report_ready && session.approval" class="ca-btn ca-btn-primary" :href="reportPdfUrl(session.id)" target="_blank" rel="noopener">승인 보고서 PDF 저장</a>
      <a v-if="session.report_ready" class="ca-btn" :class="session.approval ? 'ca-btn-ghost' : 'ca-btn-primary'" :href="reportUrl(session.id)" download>견적 근거서 엑셀 다운로드</a>
      <button type="button" class="ca-btn ca-btn-text" data-ca-reset @click="$emit('reset')">{{ resetLabel(session) }}</button>
    </div>
    <section v-if="reportBasis(session)" class="ca-next" aria-labelledby="caNextTitle">
      <ol class="ca-flow" aria-label="검토 흐름"><li v-for="(name, i) in steps" :key="name" :class="{ 'is-done': i === 0, 'is-next': i === 1 }" :aria-current="i === 1 ? 'step' : null"><b>{{ i === 0 ? '✓' : i + 1 }}</b>{{ name }}</li></ol>
      <div class="ca-next-body"><div><p class="ca-eyebrow">다음 단계</p><h4 id="caNextTitle">제안가 × 수익성 분석</h4>
        <p class="ca-desc">온디맨드·3년·5년 계약가로 가동률별 손익(표·히트맵)을 확인하고, 고른 계약가로 장기계약 시뮬레이션까지 이어서 검토합니다.</p></div>
        <button type="button" class="ca-btn ca-btn-next" data-ca-send @click="$emit('sensitivity')">수익성 분석으로 이어서 검토 <span aria-hidden="true">→</span></button>
      </div>
    </section>
  </div>
</template>
