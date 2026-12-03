<script setup>
// 계약 할인·견적 (#/discounts). 기존 contract-quote-launcher.js + contract-quote-ui.mjs.
import { computed, nextTick, ref } from 'vue';
import ContractMarket from '../components/discounts/ContractMarket.vue';
import QuoteMarket from '../components/discounts/QuoteMarket.vue';
import { requestJson } from '../api/client.js';
import { calculateContractQuote, quoteText } from '../lib/contract-quote.js';
import { krwCompact } from '../lib/fx.js';
import { fetchMarketCatalog } from '../lib/spring-market-client.js';
import { fxState } from '../stores/fx.js';
import { quote, quoteDefaults } from '../stores/quote.js';

const d = quote.draft;
const modelHelpText = 'GPU 모델을 선택하세요.';
const modelHelp = ref(modelHelpText);
const importStatus = ref(''), error = ref(''), exportStatus = ref(''), message = ref('');
const priceView = ref('quote'), marketLoaded = ref(false), resultVersion = ref(0);
const benchmark = ref(null), modelInput = ref(null), assumptions = ref(null);
const examples = { price: '예: 5.00', cost: '예: 3.00', quantity: '예: 8', monthlyHours: '예: 360', discount3: '예: 10', discount5: '예: 20' };
const modelChoice = ref('');
const syncChoice = () => { modelChoice.value = (quote.models || []).some(model => model.name === d.model) ? d.model : d.model ? '__custom__' : ''; };
syncChoice();

let loadingModels = false;
async function loadModels() {
  if (quote.models || loadingModels) return;
  loadingModels = true;
  modelHelp.value = '등록된 GPU 모델을 불러오고 있습니다…';
  try {
    const catalog = await fetchMarketCatalog(requestJson);
    quote.models = catalog.models;
    if (modelChoice.value !== '__custom__') syncChoice();
    modelHelp.value = modelHelpText;
  } catch {
    modelHelp.value = '모델 목록을 불러오지 못했습니다. 직접 입력을 이용해 주세요.';
  } finally {
    loadingModels = false;
  }
}
loadModels();

const stale = () => quote.sourceId && quote.sourceId !== quote.source?.id;
const result = computed(() => quote.result);
function invalidate(text = '조건이 변경되었습니다. 예상 견적을 다시 계산하세요.') {
  quote.result = null;
  error.value = '';
  exportStatus.value = '';
  message.value = text;
}
function onInput(event) {
  const { name, type, value } = event.target;
  // Keep the typed decimal string for the quote's precision and integer checks.
  if (type === 'number') d[name] = value;
  if (['price', 'cost'].includes(name)) { quote.sourceId = null; d.sourceLabel = '사용자 직접 입력' + (d.sourceLabel.includes('가상 예시') ? ' · 가상 예시에서 수정' : ''); }
  invalidate();
}
function chooseModel(event) {
  modelChoice.value = event.target.value;
  const custom = modelChoice.value === '__custom__';
  d.model = custom ? '' : modelChoice.value;
  if (custom) nextTick(() => modelInput.value?.focus());
  invalidate();
}
function submit() {
  quote.result = null;
  exportStatus.value = '';
  if (stale()) { error.value = '변경된 원가·제안가 결과를 다시 가져오세요.'; return; }
  try {
    quote.result = calculateContractQuote(d);
    resultVersion.value++;
    error.value = '';
    selectView('quote');
  } catch (e) {
    message.value = '입력값을 확인해 주세요.';
    error.value = e.message;
  }
}
function resetForm(values = {}) {
  Object.assign(d, quoteDefaults(), values);
  quote.sourceId = null;
  invalidate('');
  importStatus.value = '';
  selectView('quote');
  marketLoaded.value = false;
  assumptions.value.open = false;
  syncChoice();
  loadModels();
}
function applyExample() {
  resetForm({ model: 'B300 · 가상 예시', price: '5', cost: '3', quantity: '8', discount3: '10', discount5: '20', sourceLabel: '가상 예시 · 실제 시세나 권장 할인율이 아님' });
}
function selectView(view) {
  priceView.value = view;
  if (view === 'market') marketLoaded.value = true;
}
function showBenchmark() {
  selectView('quote');
  benchmark.value.scrollIntoView({ behavior: 'smooth', block: 'start' });
  benchmark.value.focus({ preventScroll: true });
}
async function copy() {
  const copiedQuote = quote.result;
  let status;
  try { await navigator.clipboard.writeText(quoteText(copiedQuote)); status = '견적 요약을 복사했습니다.'; }
  catch { status = '자동 복사를 사용할 수 없습니다. 견적 TXT 저장을 이용하세요.'; }
  if (quote.result === copiedQuote) exportStatus.value = status;
}
function download() {
  const url = URL.createObjectURL(new Blob([quoteText(quote.result)], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'GPU_contract_quote.txt';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// 원가·제안가 화면의 '견적으로 보내기'로 들어온 경우 그 결과를 가져온다.
function importCost() {
  const source = quote.source;
  if (!source || !(Number(source.price) > 0)) { importStatus.value = '현재 가져올 계산 결과가 없습니다. 원가·제안가에서 먼저 계산하세요.'; return; }
  d.currency = 'USD'; d.price = Number(source.price).toFixed(6); d.cost = Number(source.cost).toFixed(6);
  d.sourceLabel = '원가·제안가 계산 결과 · USD · ' + source.time + ' · 대상 GPU·사양 직접 확인';
  quote.sourceId = source.id;
  invalidate();
  importStatus.value = '우리 목표 판매단가와 참고 원가를 가져왔습니다. 소수 6자리 기준이며 GPU 모델·계약 수량은 직접 확인하세요.';
}
if (quote.autoImport) { quote.autoImport = false; importCost(); }

const emptyMessage = computed(() => stale() ? '원가·제안가의 가정이 변경되었습니다. 다시 계산한 결과를 가져오거나 기준 판매단가를 직접 입력하세요.' : message.value);
const showResult = computed(() => result.value && !stale());
const money = (cents, currency) => (cents / 100).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currency;
const krw = (usd, currency) => currency === 'USD' ? krwCompact(usd, null, fxState.fx, fxState.manual) : null;
const rowsOf = (label, cell, cls = '') => ({ label, cell, cls });
const comparisonRows = computed(() => {
  if (!showResult.value) return [];
  const i = result.value.input;
  const amount = cents => ({ text: money(cents, i.currency), krw: krw(cents / 100, i.currency) });
  return [
    rowsOf('예상 GPU 이용료', row => amount(row.totalCents), 'cq-estimate'),
    rowsOf('할인 전 총액', row => amount(row.baselineCents)),
    rowsOf('절감액', row => amount(row.savingCents)),
    rowsOf('할인 단가 / GPU·시간', row => ({ text: row.unit.toLocaleString('ko-KR', { maximumFractionDigits: 10 }) + ' ' + i.currency, krw: krw(row.unit, i.currency) })),
    rowsOf('월평균 이용료', row => amount(row.monthlyCents)),
    rowsOf('총 과금 GPU·시간', row => ({ text: row.gpuHours.toLocaleString('ko-KR') })),
    rowsOf('원가 점검', row => ({ notes: costStatus(row, i) })),
  ];
});
function costStatus(row, i) {
  const notes = [];
  if (row.free) notes.push({ warn: '100% 할인 · GPU 이용료가 0입니다.' });
  if (row.belowCost) notes.push({ warn: '원가 미달 · 할인 단가가 참고 원가보다 낮습니다.' });
  else if (i.cost === '') notes.push({ text: '참고 원가 미입력' });
  else notes.push({ text: row.margin == null ? '이익률 산출 불가' : `입력 원가 기준 이익률 ${(row.margin * 100).toFixed(2)}%` });
  return notes;
}
</script>

<template>
  <section id="v-discounts" class="view">
    <div class="mv cp-page rw-page rw-contracts cq-page">
      <header class="cp-hero"><span class="banner-label">계약 조건 검토</span><h1>계약 할인 <em>· 예상 견적</em></h1><p>우리 판매단가와 할인율로 장기계약 견적을 계산하고 경쟁사 공개 가격을 참고합니다.</p></header>
      <div class="cq-path"><span>GPU 1개당 시간당 판매단가</span><b>×</b><span>(1 − 할인율 ÷ 100)</span><b>×</b><span>GPU 수</span><b>×</b><span>계약 전체 과금 시간</span><b>=</b><strong>예상 GPU 이용료</strong></div>
      <div class="cq-layout">
        <section class="cq-panel">
          <div class="cp-results-head cq-section-head"><div><h2>계약 조건 입력</h2><p>경쟁사 온디맨드 가격이 없어도 직접 입력한 단가로 계산할 수 있습니다.</p></div></div>
          <p role="status" data-import-status>{{ importStatus }}</p>
          <form data-quote-form novalidate @input="onInput" @submit.prevent="submit">
            <div class="cq-fields">
              <div class="cq-model-field">
                <label for="cq-model-choice">견적 대상 GPU·상품<select id="cq-model-choice" :value="modelChoice" name="modelChoice" @change="chooseModel"><option value="">GPU 모델 선택</option><option v-for="model in quote.models || []" :key="model.name" :value="model.name">{{ model.name }}</option><option value="__custom__">직접 입력</option></select><small data-model-help>{{ modelHelp }}</small></label>
                <label v-show="modelChoice === '__custom__'" for="cq-model" data-model-custom>상품명·세부 사양<input id="cq-model" ref="modelInput" v-model="d.model" name="model" maxlength="120" placeholder="예: B300 · 8 GPU 서버"></label>
              </div>
              <label for="cq-price">기준 판매단가 (USD / GPU·시간)<input id="cq-price" :value="d.price" name="price" type="number" min="0" step="any" :placeholder="examples.price"><small>할인 적용 전 우리 판매단가</small></label>
              <label for="cq-quantity">계약 GPU 수량<input id="cq-quantity" :value="d.quantity" name="quantity" type="number" min="0" step="1" :placeholder="examples.quantity"></label>
              <label for="cq-cost">참고 원가 (USD / GPU·시간, 선택)<input id="cq-cost" :value="d.cost" name="cost" type="number" min="0" step="any" :placeholder="examples.cost"><small>할인 단가와 비교할 원가를 입력하세요.</small></label>
              <label for="cq-billing">과금 기준<select id="cq-billing" v-model="d.billing" name="billing"><option value="full">24시간 전체 예약 · 연 8,760시간</option><option value="monthly">월 과금 시간 직접 입력</option></select><small>예약 계약은 실제 사용률과 별개로 전체 시간 과금을 가정합니다.</small></label>
              <div v-show="d.billing !== 'full'" data-monthly><label for="cq-monthlyHours">GPU당 월 과금 시간<input id="cq-monthlyHours" :value="d.monthlyHours" name="monthlyHours" type="number" min="0" step="0.01" :placeholder="examples.monthlyHours"><small>월 평균 0 초과~730시간 · 소수 2자리까지</small></label></div>
            </div>
            <fieldset class="cq-discounts"><legend>계약기간별 할인율</legend><p>확인할 기간만 입력하세요.</p><div class="cq-fields">
              <label for="cq-discount3">3년 계약 할인율 (%)<input id="cq-discount3" :value="d.discount3" name="discount3" type="number" min="0" step="0.01" :placeholder="examples.discount3"><small>사용자 지정 · 0~100%</small></label>
              <label for="cq-discount5">5년 계약 할인율 (%)<input id="cq-discount5" :value="d.discount5" name="discount5" type="number" min="0" step="0.01" :placeholder="examples.discount5"><small>사용자 지정 · 0~100%</small></label>
            </div></fieldset>
            <div class="cq-actions"><button type="submit" class="mv-btn primary cq-calculate">예상 견적 계산</button><button type="button" class="mv-btn" data-example @click="applyExample">가상 예시 적용</button><button type="button" class="mv-btn" data-clear @click="resetForm()">초기화</button></div>
            <p data-error role="alert" class="cq-error">{{ error }}</p>
          </form>
        </section>
        <section class="cq-output" aria-label="견적 계산 결과">
          <div data-result aria-live="polite">
            <div v-if="!showResult" class="cq-empty"><span class="cq-eyebrow">예상 견적</span><h2>계약 조건을 먼저 확인하세요</h2><p>{{ emptyMessage || '판매단가·수량·할인율을 입력하면 3년과 5년 견적을 나란히 보여드립니다.' }}</p><ul><li>할인율을 임의로 추천하지 않습니다.</li><li>월평균과 계약기간 전체의 예상 GPU 이용료를 함께 확인합니다.</li><li>참고 원가가 있으면 원가 미달 여부를 점검합니다.</li></ul></div>
            <template v-else>
              <div class="cp-results-head cq-section-head"><div><h2>장기계약 예상 견적</h2><p>{{ result.input.model }} · {{ result.input.quantity }} GPU · {{ result.input.currency }} · {{ result.input.sourceLabel }}</p></div><span class="cq-badge">확정 계약가 아님</span></div>
              <table class="cq-comparison" aria-label="계약기간별 예상 견적">
                <thead><tr><th scope="col">비교 항목</th><th v-for="row in result.rows" :key="row.years" scope="col">{{ row.years }}년 계약<small>{{ row.discount }}% 할인</small></th></tr></thead>
                <tbody>
                  <tr v-for="line in comparisonRows" :key="line.label" :class="line.cls"><th scope="row">{{ line.label }}</th>
                    <td v-for="row in result.rows" :key="row.years">
                      <template v-if="line.cell(row).notes"><template v-for="(note, n) in line.cell(row).notes" :key="n"><br v-if="n"><span v-if="note.warn" class="cq-warning">{{ note.warn }}</span><template v-else>{{ note.text }}</template></template></template>
                      <template v-else>{{ line.cell(row).text }}<small v-if="line.cell(row).krw" class="cq-krw">{{ line.cell(row).krw }}</small></template>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p class="cq-fee-note">세금·네트워크·스토리지 등 부가 비용 별도</p>
              <p v-if="result.input.currency === 'USD'" class="cq-fx-note">원화는 상단 표시 환율로 환산한 참고금액입니다.</p>
              <div class="cq-actions cq-result-actions"><button type="button" class="mv-btn" data-copy @click="copy">견적 요약 복사</button><button type="button" class="mv-btn" data-download @click="download">견적 TXT 저장</button><button type="button" class="mv-btn" data-show-benchmark @click="showBenchmark">경쟁사 약정 가격 보기</button></div>
              <p data-export-status role="status">{{ exportStatus }}</p>
            </template>
          </div>
          <details ref="assumptions" class="cq-assumptions"><summary>계산 방식</summary>
            <p>할인 단가 = 기준 판매단가 × (1 − 할인율 ÷ 100)</p>
            <p>예상 GPU 이용료 = 할인 단가 × GPU 수 × GPU당 연간 과금 시간 × 계약 연수</p>
            <p>24시간 전체 예약은 GPU당 연 8,760시간(365일), 월평균 730시간입니다. 월 과금 시간을 직접 입력하면 입력값 × 12개월을 연간 과금 시간으로 사용합니다.</p>
            <p v-show="showResult" data-applied-hours>{{ showResult ? `이번 견적에 적용한 GPU당 연간 과금 시간은 ${result.annualHours.toLocaleString('ko-KR')}시간입니다.` : '' }}</p>
          </details>
        </section>
      </div>
      <section ref="benchmark" class="cq-benchmark" data-benchmark tabindex="-1">
        <div class="cp-results-head cq-section-head"><h2>경쟁사 장기약정 가격 비교</h2>
          <div class="cp-modes" role="group" aria-label="경쟁사 가격 보기 방식">
            <button type="button" class="mv-btn" :class="{ primary: priceView === 'quote' }" data-price-view="quote" :aria-pressed="String(priceView === 'quote')" @click="selectView('quote')">3년·5년 견적 비교</button>
            <button type="button" class="mv-btn" :class="{ primary: priceView === 'market' }" data-price-view="market" :aria-pressed="String(priceView === 'market')" @click="selectView('market')">요금제별 가격 조회</button>
          </div>
        </div>
        <div v-show="priceView === 'quote'" data-benchmark-body>
          <div v-if="showResult"><QuoteMarket :key="resultVersion" :quote="result" /></div>
          <p v-else class="cq-market-note">GPU와 계약 조건을 입력하고 <b>예상 견적 계산</b>을 누르면, 이곳에 경쟁사의 온디맨드·3년·5년 약정 가격을 함께 표시합니다.</p>
        </div>
        <div v-show="priceView === 'market'" data-market><ContractMarket v-if="marketLoaded" /></div>
      </section>
    </div>
  </section>
</template>
