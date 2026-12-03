<script setup>
import { vSectionEnter } from '../../directives/workspaceMotion.js';
import { openObservation } from '../../stores/evidence.js';
// 견적 화면의 '요금제별 가격 조회' (기존 erd-preview.js renderContractMarket, embedded)
import { computed, ref, shallowRef } from 'vue';
import FxPrice from '../FxPrice.vue';
import { requestJson } from '../../api/client.js';
import { downloadCSV, money } from '../../lib/format.js';
import { krwCompact } from '../../lib/fx.js';
import { fetchContractCatalog, fetchContractComparison, filterContractProducts, isContractOffer, matchesContractTerms } from '../../lib/spring-contracts.js';
import { fxState } from '../../stores/fx.js';
import { contractView as V } from '../../stores/quote.js';

const priceKind = { EXACT: '확정가', SCENARIO: '시나리오', FROM: '시작가', RANGE: '가격 범위', UNKNOWN: '가격 구분 미확인' };
const freshness = { CURRENT: '관측 시각 확인', STALE: '관측 시각 확인', UNKNOWN: '확인 시각 미확인' };
const reasons = {
  BASE_PRICE_MISSING: '확인한 양수 온디맨드 확정가가 없습니다.',
  AMBIGUOUS_BASE_PRICE: '조건을 충족하는 온디맨드 기준가가 하나로 정해지지 않았습니다.',
  COMMITMENT_PRICE_STALE: '약정 가격 조건을 확인해 주세요.',
  COMMITMENT_PRICE_NOT_AVAILABLE: '최근 점검에서 약정 가격을 확보하지 못했습니다.',
  COMMITMENT_PRICE_NOT_EXACT: '약정 요금의 확정가 근거가 없습니다.',
  COMMITMENT_PRICE_MISSING: '비교할 약정 환산 단가가 없습니다.',
  CONDITIONS_NOT_COMPARABLE: '환산 규칙, 최소 물량, 약정기간 또는 결제 조건이 일치하지 않거나 미확인입니다.',
  PRICE_NOT_OBSERVED: '가격 관측이 없습니다.',
  LATEST_PRICE_NOT_AVAILABLE: '최근 점검에서 가격을 확보하지 못했습니다.',
};
const componentNames = { HOURLY_RATE: '시간요금', UPFRONT_FEE: '선납금', COMMITMENT_TOTAL: '약정 총액', LIST_PRICE: '표시가', DISCOUNT_RATE: '공개 할인율', RANGE_MIN: '범위 하한', RANGE_MAX: '범위 상한' };
const priceUnit = { HOUR: '/ 시간', DAY: '/ 일', MONTH: '/ 월', YEAR: '/ 년', CONTRACT: '/ 계약' };
const payment = { ALL_UPFRONT: '전액 선납', PARTIAL_UPFRONT: '일부 선납', NO_UPFRONT: '선납 없음', NOT_APPLICABLE: '해당 없음' };
const typeName = { ON_DEMAND: '온디맨드', SPOT: '스팟', COMMITMENT: '약정' };
const originalAmount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 10 });
const termName = term => ({ NONE: '기간 약정 없음', UNKNOWN: '약정기간 미확인', 12: '1년', 36: '3년' }[term] || term + '개월');
const offerName = offer => offer.contractProductType || typeName[offer.contractType] || offer.contractType;
const payName = offer => payment[offer.paymentOption] || '지불 방식 미확인';
const amountOf = offer => offer?.effective?.status === 'OK' ? offer.effective.amount : null;
const rateOf = offer => offer.discount?.status === 'OK' ? offer.discount.discountRate : null;
const reason = code => reasons[code] || code || '비교 가능한 기준가를 확인하지 못했습니다.';
const utc = x => x ? new Date(x).toISOString().replace('T', ' ').replace('.000Z', ' UTC').replace(/\.\d+Z$/, ' UTC') : '미확인';
const krw = value => krwCompact(value, null, fxState.fx, fxState.manual);
const productName = product => [product.providerName, product.modelName, product.originalProductName, product.regionCode, product.gpuCount == null ? 'GPU 수 미확인' : product.gpuCount + ' GPU'].filter(Boolean).join(' · ');

const catalog = shallowRef(null), comparison = shallowRef(null), error = ref(''), state = ref('loading');
let selected = 0;

async function load() {
  error.value = '';
  state.value = 'loading';
  try {
    catalog.value = await fetchContractCatalog(requestJson);
    for (const [, , key, options] of filters.value) if (!options.some(([value]) => value === V.filters[key])) V.filters[key] = 'ALL';
    await loadProduct();
  } catch (e) {
    error.value = e.message;
    state.value = 'fatal';
  }
}
load();

const filters = computed(() => {
  if (!catalog.value) return [];
  const offers = catalog.value.products.flatMap(product => [...product.offers.values()]).filter(offer => isContractOffer(offer.contractType));
  const all = ['ALL', '전체'];
  return [
    ['contractModel', 'GPU 모델', 'modelId', [all, ...catalog.value.models.map(model => [model.id, model.name])]],
    ['contractProvider', '사업자', 'providerId', [all, ...catalog.value.providers.map(provider => [provider.id, provider.name])]],
    ['contractType', '요금제', 'type', [all, ...[...new Set(offers.map(offer => offer.contractProductType).filter(Boolean))].sort().map(type => [type, type])]],
    ['contractTerm', '약정기간', 'term', [all, ['12', '1년'], ['36', '3년'], ['NONE', '기간약정 없음']]],
  ];
});
const products = computed(() => catalog.value ? filterContractProducts(catalog.value.products, V.filters) : []);
const product = computed(() => products.value.find(option => option.id === V.productId) ?? products.value[0]);
function chooseProduct(id) {
  if (V.productId !== id) { V.productId = id; V.choices = {}; }
}
async function loadProduct() {
  const pending = ++selected;
  chooseProduct(product.value?.id ?? '');
  if (!product.value) { comparison.value = null; state.value = 'no-products'; return; }
  try {
    if (comparison.value?.productId !== product.value.id) {
      comparison.value = null;
      state.value = 'loading';
      const result = await fetchContractComparison(requestJson, product.value);
      if (pending !== selected) return;
      comparison.value = result;
    }
    state.value = comparison.value.items.some(offer => isContractOffer(offer.contractType) && matchesContractTerms(offer, V.filters)) ? 'ready' : 'no-plans';
  } catch (e) {
    if (pending === selected) { error.value = e.message; state.value = 'error'; }
  }
}
function setFilter(key, value) { V.filters[key] = value; loadProduct(); }
function setProduct(id) { chooseProduct(id); loadProduct(); }

const rows = computed(() => state.value === 'ready' ? comparison.value.items.filter(offer => offer.contractType === 'ON_DEMAND' || matchesContractTerms(offer, V.filters)) : []);
const baseline = computed(() => comparison.value?.baseline);
const offerCount = computed(() => rows.value.filter(offer => offer.contractType === 'SPOT' || offer.contractType === 'COMMITMENT').length);
const calculated = computed(() => rows.value.filter(offer => rateOf(offer) != null).length);

// 기간별 카드 (기존 contractCards)
const picks = computed(() => [['spot', '스팟'], ['12', '1년 약정'], ['36', '3년 약정']].map(([key, title]) => {
  const options = rows.value.filter(offer => key === 'spot' ? offer.contractType === 'SPOT' : offer.contractType === 'COMMITMENT' && String(offer.months) === key);
  return { key, title, options, selected: options.find(offer => offer.offerId === V.choices[key]) ?? options[0] };
}));
const onDemand = computed(() => rows.value.filter(offer => offer.contractType === 'ON_DEMAND'));
const base = computed(() => baseline.value ?? (onDemand.value.length === 1 ? onDemand.value[0] : null));
const best = computed(() => picks.value.filter(p => p.key !== 'spot' && amountOf(p.selected) != null && rateOf(p.selected) != null)
  .reduce((m, p) => m == null || Number(amountOf(p.selected)) < Number(amountOf(m.selected)) ? p : m, null));

function vsBase(offer) {
  if (offer.contractType === 'ON_DEMAND') return offer === baseline.value ? { base: true } : { muted: '온디맨드 관측가' };
  if (offer.contractType === 'SPOT') return { muted: '중단 가능 · 할인율 비교 제외' };
  const rate = rateOf(offer);
  if (rate == null) return amountOf(offer) == null ? { muted: '산출 불가' } : { muted: '산출 불가', note: reason(offer.discount?.reason) };
  const percent = Number(rate) * 100, baseAmount = amountOf(baseline.value), amount = amountOf(offer);
  const difference = baseAmount == null || amount == null ? null : Number(baseAmount) - Number(amount);
  return { rate: `${percent < 0 ? '+' : '−'}${Math.abs(percent).toFixed(1)}%`, up: percent < 0, note: difference == null ? '' : `${difference < 0 ? '추가' : '절감'} ${money(Math.abs(difference))} / GPU·시간` };
}
function discount(offer) {
  if (offer.contractType === 'ON_DEMAND') return offer === baseline.value ? { label: '비교 기준가', cls: 'is-base' } : { text: '온디맨드 관측가' };
  if (offer.contractType === 'SPOT') return { label: '스팟 관측가', cls: 'is-missing', note: '중단 가능' };
  const rate = rateOf(offer);
  if (rate == null) return { label: '할인율 산출 불가', cls: 'is-missing', note: reason(offer.discount?.reason) };
  const percent = Number(rate) * 100, baseAmount = amountOf(baseline.value), amount = amountOf(offer);
  const difference = baseAmount == null || amount == null ? null : Number(baseAmount) - Number(amount);
  return { label: `${Math.abs(percent).toFixed(1)}% ${percent < 0 ? '높음' : percent > 0 ? '할인' : '차이'}`, cls: percent < 0 ? 'is-increase' : '', after: difference == null ? '' : `${difference < 0 ? '추가' : difference > 0 ? '절감' : '차액'} ${money(Math.abs(difference))} / GPU·시간` };
}
function originalPrice(offer) {
  const observation = offer.observation;
  if (!observation?.components.length) return [observation?.rawPriceText == null || observation.rawPriceText === '' ? '미확인' : observation.rawPriceText];
  return observation.components.map(component => {
    let amount = component.rawValue;
    if (component.type === 'DISCOUNT_RATE' && component.discountRate != null) amount = (Number(component.discountRate) * 100).toLocaleString('ko-KR', { maximumFractionDigits: 6 }) + '%';
    else if (component.amount != null) amount = [originalAmount.format(Number(component.amount)), component.currency, priceUnit[component.timeUnit] || component.timeUnit].filter(Boolean).join(' ');
    return `${componentNames[component.type] || component.type} · ${amount == null || amount === '' ? '미확인' : amount}`;
  });
}
function priceNote(offer) {
  const effective = offer.effective ?? {};
  const labels = [priceKind[effective.kind], freshness[offer.freshness]];
  if (amountOf(offer) == null) labels.push(reason(effective.reason));
  labels.push(...(effective.assumptions ?? []));
  return labels.filter(Boolean).join(' · ');
}
function csv() {
  const p = product.value, b = baseline.value;
  downloadCSV('GPU_spot_commitments_discounts.csv',
    ['상품ID', '오퍼ID', '관측ID', '사업자', '모델', '상품', 'SKU', '리전', 'GPU수', '계약종류', '약정개월', '지불방식', '원본가격요소', '실효USD_GPU시간', '가격구분', '가격상태', '최신성', '온디맨드USD_GPU시간', '온디맨드오퍼ID', '할인율퍼센트', '할인율상태', '할인율산출사유', '수집UTC', '출처'],
    rows.value.map(offer => [p.id, offer.offerId, offer.observationId, p.providerName, p.modelName, p.originalProductName, p.sku, p.regionCode, p.gpuCount, offer.contractProductType, offer.months, offer.paymentOption,
      JSON.stringify(offer.observation?.components ?? []), amountOf(offer), offer.effective?.kind, offer.effective?.status, offer.freshness, amountOf(b), b?.offerId,
      rateOf(offer) == null ? '' : (Number(rateOf(offer)) * 100).toFixed(4), offer.discount?.status, offer.discount?.reason, offer.collectedAt,
      (offer.observation?.evidence ?? []).map(source => source.sourceUrl).filter(Boolean).join(' ')]));
}
const evidenceId = offer => `spring-${offer.observationId}-${offer.effective?.normalizationId ?? 'none'}`;
</script>

<template>
  <div v-if="state === 'fatal'" class="mv"><div class="mv-note" role="alert"><b>계약 비교 조회 실패</b><p>{{ error }}</p><button id="contractRetry" type="button" class="mv-btn" @click="load">다시 시도</button></div></div>
  <div v-else-if="!catalog" class="mv"><div class="mv-note" role="status">계약 비교를 조회하고 있습니다.</div></div>
  <div v-else id="mvContracts" class="mv">
    <section class="mv-controls"><div class="mv-filterline">
      <label v-for="[id, label, key, options] in filters" :key="id">{{ label }}<select :id="id" :value="V.filters[key]" :disabled="!options.length" @change="setFilter(key, $event.target.value)"><option v-for="[value, text] in options" :key="value" :value="value">{{ text }}</option></select></label>
      <button id="contractCSV" type="button" class="mv-btn" :disabled="!rows.length" @click="csv">선택 자료 CSV ↓</button>
    </div></section>
    <section v-section-enter class="discount-comparison">
      <label>비교할 상품 · 리전<select id="contractBaseline" :value="V.productId" :disabled="!products.length" @change="setProduct($event.target.value)"><option v-for="item in products" :key="item.id" :value="item.id">{{ productName(item) }}</option><option v-if="!products.length">해당 상품 없음</option></select></label>
      <div v-if="state === 'no-products'" class="mv-empty" role="status"><h3>선택 조건의 상품이 없습니다.</h3><p>GPU 모델, 사업자 또는 요금제를 변경해 보세요.</p></div>
      <div v-else-if="state === 'loading'" class="mv-note" role="status">계약 비교를 조회하고 있습니다.</div>
      <div v-else-if="state === 'error'" class="mv-note" role="alert"><b>계약 비교 조회 실패</b><p>{{ error }}</p><button id="contractRetry" type="button" class="mv-btn" @click="loadProduct">다시 시도</button></div>
      <div v-else-if="state === 'no-plans'" class="mv-empty" role="status"><h3>선택 조건의 스팟·약정 가격 자료가 없습니다.</h3></div>
      <template v-else>
        <div class="ct">
          <dl class="ct-strip" aria-label="계약 기간별 GPU·시간당 가격">
            <div class="ct-cell"><dt>온디맨드</dt><dd>
              <template v-if="base"><strong>{{ money(amountOf(base)) }}</strong><small v-if="amountOf(base) != null" class="v02-krw ct-krw">{{ krw(amountOf(base)) }}</small><span class="ct-line">{{ baseline ? '비교 기준가' : '온디맨드 관측가' }}</span><span class="ct-plan">{{ offerName(base) }}</span></template>
              <template v-else><strong class="ct-none">미확정</strong><span class="ct-line">{{ onDemand.length ? '아래 표에서 확인' : '온디맨드 관측가 없음' }}</span></template>
            </dd></div>
            <div v-for="pick in picks" :key="pick.key" class="ct-cell" :class="{ 'is-empty': !pick.selected, 'is-best': pick.selected && pick === best }"><dt>{{ pick.title }}</dt><dd>
              <template v-if="!pick.selected"><strong class="ct-none">—</strong><span class="ct-line">선택 조건의 요금제 없음</span></template>
              <template v-else>
                <strong>{{ amountOf(pick.selected) == null ? '—' : money(amountOf(pick.selected)) }}</strong><small v-if="amountOf(pick.selected) != null" class="v02-krw ct-krw">{{ krw(amountOf(pick.selected)) }}</small>
                <span class="ct-line"><template v-if="pick.key === 'spot'">중단 가능 · 할인율 비교 제외</template><template v-else-if="vsBase(pick.selected).base"><span class="ct-base">기준</span></template><template v-else-if="vsBase(pick.selected).rate"><b class="ct-rate" :class="{ 'is-up': vsBase(pick.selected).up }">{{ vsBase(pick.selected).rate }}</b><small v-if="vsBase(pick.selected).note">{{ vsBase(pick.selected).note }}</small></template><template v-else><span class="ct-muted">{{ vsBase(pick.selected).muted }}</span><small v-if="vsBase(pick.selected).note">{{ vsBase(pick.selected).note }}</small></template></span>
                <select v-if="pick.options.length > 1" :id="`contractChoice${pick.key}`" :aria-label="`${pick.title} 비교 요금제`" :value="pick.selected.offerId" @change="V.choices[pick.key] = $event.target.value"><option v-for="offer in pick.options" :key="offer.offerId" :value="offer.offerId">{{ [offerName(offer), payName(offer), money(amountOf(offer))].join(' · ') }}</option></select>
                <span v-else class="ct-plan">{{ offerName(pick.selected) }} · {{ payName(pick.selected) }}</span>
              </template>
            </dd></div>
          </dl>
        </div>
        <div class="mv-note">
          <b>스팟·약정 {{ offerCount }}개 · 약정 할인율 산출 {{ calculated }}건</b>
          <p>약정 할인율은 같은 상품 ID의 단일 온디맨드 기준가를 사용합니다. 확인한 확정가, 환산 규칙, 최소 물량, 기간 및 지불 조건을 확인합니다.</p>
          <p>공개 할인율을 적용한 추정 단가는 시나리오로 표시합니다. 스팟은 중단될 수 있으며 약정 할인율과 별개로 관측가를 표시합니다. {{ comparison.disclaimer }}</p>
        </div>
        <div class="mv-tablebox" tabindex="0" role="region" aria-label="계약별 가격 표">
          <table class="mv-table ct-orig">
            <thead><tr><th>사업자 / 모델 / 상품</th><th>리전 / GPU 수</th><th>요금제 / 약정 / 지불</th><th>원본 가격 구성</th><th>USD / GPU·시간</th><th>온디맨드 기준가</th><th>온디맨드 대비 차이 / 할인율</th><th>수집일 (UTC) / 출처</th></tr></thead>
            <tbody>
              <tr v-for="offer in rows" :key="offer.offerId">
                <td>{{ product.providerName }} · {{ product.modelName }}<span>{{ product.originalProductName || '미확인' }}</span></td>
                <td>{{ product.regionCode || '미확인' }}<span>{{ product.gpuCount == null ? 'GPU 수 미확인' : product.gpuCount + ' GPU' }}</span></td>
                <td>{{ offerName(offer) }}<span>{{ termName(offer.term) }} · {{ payName(offer) }}</span></td>
                <td><template v-for="(line, i) in originalPrice(offer)" :key="i"><br v-if="i">{{ line }}</template></td>
                <td><FxPrice :usd="amountOf(offer)" /><span>{{ priceNote(offer) }}</span></td>
                <td><template v-if="baseline"><FxPrice :usd="amountOf(baseline)" /><span>{{ utc(baseline.collectedAt) }}</span></template><template v-else>기준가 미확정</template></td>
                <td><template v-if="discount(offer).text">{{ discount(offer).text }}</template><template v-else><b class="mv-saving" :class="discount(offer).cls">{{ discount(offer).label }}</b><span v-if="discount(offer).note">{{ discount(offer).note }}</span><template v-if="discount(offer).after"> <span>{{ discount(offer).after }}</span></template></template></td>
                <td>{{ utc(offer.collectedAt) }}<button v-if="offer.observationId" type="button" class="mv-btn" :data-observation="evidenceId(offer)" @click="openObservation(evidenceId(offer), null, $event.currentTarget)">상세·근거</button><template v-else>출처 미확보</template></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </div>
</template>
