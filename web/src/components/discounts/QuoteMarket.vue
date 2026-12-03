<script setup>
import { openObservation } from '../../stores/evidence.js';
// 견적 결과 아래 '3년·5년 견적 비교' (기존 contract-quote-market.mjs mountQuoteMarket)
import { computed, ref, shallowRef, watch } from 'vue';
import { requestJson } from '../../api/client.js';
import { catalogFor, freshness, kind, marketDate, matchQuoteModel, pay, price, quoteMarketRows } from '../../lib/contract-quote-market.js';
import { krwCompact } from '../../lib/fx.js';
import { fetchContractComparison } from '../../lib/spring-contracts.js';
import { fxState } from '../../stores/fx.js';

const props = defineProps({ quote: { type: Object, required: true } });
const pageSize = 6;
const catalog = shallowRef(null), error = ref('');
const modelId = ref(''), providerId = ref(''), region = ref(''), page = ref(0);
const results = shallowRef(null), loadingRows = ref(false);
const cache = new Map();
let revision = 0;

async function loadCatalog() {
  error.value = '';
  try {
    const data = await catalogFor(requestJson);
    const relevant = product => [...product.offers.values()].some(o => o.contractType === 'ON_DEMAND' || (o.contractType === 'COMMITMENT' && [36, 60].includes(Number(o.months))));
    const priority = product => [...product.offers.values()].reduce((score, o) => score + (o.contractType === 'COMMITMENT' && [36, 60].includes(Number(o.months)) ? (o.eligible ? 100 : 1) : 0), 0);
    catalog.value = { ...data, products: data.products.filter(relevant).sort((a, b) => priority(b) - priority(a)) };
    modelId.value = matchQuoteModel(props.quote.input.model, catalog.value.models)?.id ?? '';
  } catch (e) {
    error.value = e.message;
  }
}
loadCatalog();

const regions = computed(() => [...new Set((catalog.value?.products || []).filter(p => p.modelId === modelId.value && (!providerId.value || p.providerId === providerId.value)).map(p => p.regionCode || ''))].filter(Boolean).sort());
const model = computed(() => catalog.value?.models.find(m => m.id === modelId.value));
const all = computed(() => (catalog.value?.products || []).filter(p => p.modelId === modelId.value && (!providerId.value || p.providerId === providerId.value) && (!region.value || p.regionCode === region.value)));
const summary = computed(() => props.quote.rows.map(row => `${row.years}년 ${price(row.unit)} ${props.quote.input.currency}`).join(' · '));

function change() {
  if (region.value && !regions.value.includes(region.value)) region.value = '';
  page.value = 0;
}
async function loadRows() {
  const ticket = ++revision;
  results.value = null;
  if (!catalog.value || !modelId.value || !all.value.length) return;
  loadingRows.value = true;
  const products = all.value.slice(page.value * pageSize, (page.value + 1) * pageSize);
  const loaded = await Promise.all(products.map(async product => {
    try {
      if (!cache.has(product.id)) cache.set(product.id, fetchContractComparison(requestJson, product));
      return { product, rows: quoteMarketRows(product, await cache.get(product.id)) };
    } catch (e) {
      cache.delete(product.id);
      return { product, error: e };
    }
  }));
  if (ticket !== revision) return;
  loadingRows.value = false;
  results.value = loaded;
}
watch([catalog, modelId, providerId, region, page], loadRows);

const krw = value => value == null ? null : krwCompact(value, null, fxState.fx, fxState.manual);
const productName = product => product.originalProductName || product.sku || '상품명 미확인';
const rate = value => (Math.abs(value) * 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
</script>

<template>
  <p v-if="!catalog && !error" role="status">같은 GPU의 경쟁사 약정 가격을 조회하고 있습니다.</p>
  <template v-else-if="error"><p role="alert">경쟁사 가격을 불러오지 못했습니다. {{ error }}</p><button type="button" class="mv-btn" data-retry @click="loadCatalog">다시 조회</button></template>
  <template v-else>
    <div class="cq-benchmark-controls">
      <label>비교 GPU 모델<select v-model="modelId" name="model" @change="change"><option value="">모델 선택</option><option v-for="m in catalog.models" :key="m.id" :value="m.id">{{ m.name }}</option></select></label>
      <label>사업자<select v-model="providerId" name="provider" @change="change"><option value="">전체 사업자</option><option v-for="p in catalog.providers" :key="p.id" :value="p.id">{{ p.name }}</option></select></label>
      <label>리전<select v-model="region" name="region" @change="change"><option value="">전체 리전</option><option v-for="r in regions" :key="r" :value="r">{{ r }}</option></select></label>
    </div>
    <div data-market-rows aria-live="polite">
      <p v-if="!modelId" class="cq-market-note">입력한 상품명에서 비교 모델을 하나로 확인하지 못했습니다. 위에서 GPU 모델을 선택하세요.</p>
      <p v-else-if="!all.length" class="cq-market-note">{{ model?.name }} · 선택 조건의 수집 데이터가 없습니다. 미판매를 뜻하지 않습니다.</p>
      <p v-else-if="loadingRows || !results" role="status">상품별 온디맨드·3년·5년 약정 가격을 조회하고 있습니다.</p>
      <template v-else>
        <div class="cq-benchmark-summary"><b>{{ model?.name }} 경쟁사 공개 관측가</b><p>우리 견적({{ quote.input.model }}) 할인 단가: {{ summary }} / GPU·시간</p><p>경쟁사 금액은 USD / GPU·시간입니다.{{ quote.input.currency === 'KRW' ? ' 우리 견적은 KRW이며 환율 변환을 적용하지 않았습니다.' : '' }} 같은 칩이어도 서버 구성·리전·최소 물량·서비스 조건이 다를 수 있습니다.</p></div>
        <p id="cq-benchmark-footnote" class="cq-benchmark-footnote">할인율은 각 사업자의 동일 상품·리전 온디맨드 기준가에 대한 값입니다. 검증된 비교 결과가 없으면 산출하지 않습니다. 5년 데이터가 없을 때 3년 가격으로 추정하지 않습니다.</p>
        <div class="cq-benchmark-table-wrap" tabindex="0" role="region" aria-label="경쟁사 3년 5년 약정 비교">
          <table class="mv-table cq-benchmark-table" aria-describedby="cq-benchmark-footnote">
            <thead><tr><th>사업자 · 상품 / 리전</th><th>약정 / 결제 조건</th><th>온디맨드 관측 단가</th><th>약정 환산 단가</th><th>온디맨드 대비 할인율</th><th>수집 시각 / 근거</th></tr></thead>
            <tbody>
              <template v-for="item in results" :key="item.product.id">
                <tr v-if="item.error">
                  <td><b>{{ item.product.providerName }}</b><span>{{ productName(item.product) }}</span><span>{{ item.product.regionCode || '리전 미확인' }} · {{ item.product.gpuCount ?? '?' }} GPU / 상품</span><small>상품 #{{ item.product.id }}{{ item.product.configurationVersion == null ? '' : ' · 구성 v' + item.product.configurationVersion }}</small></td>
                  <td colspan="5">조회 실패 · {{ item.error.message }} <button class="mv-btn" type="button" data-retry-row @click="loadRows">다시 조회</button></td>
                </tr>
                <template v-else><tr v-for="(row, i) in item.rows" :key="i">
                  <td><b>{{ item.product.providerName }}</b><span>{{ productName(item.product) }}</span><span>{{ item.product.regionCode || '리전 미확인' }} · {{ item.product.gpuCount ?? '?' }} GPU / 상품</span><small>상품 #{{ item.product.id }}{{ item.product.configurationVersion == null ? '' : ' · 구성 v' + item.product.configurationVersion }}</small></td>
                  <td><b>{{ row.months / 12 }}년 약정</b><span>{{ row.offer ? pay[row.offer.paymentOption] || '결제 조건 미확인' : '데이터 없음' }}</span><small>{{ row.offer?.contractProductType || '' }}</small></td>
                  <td>{{ price(row.baselineAmount) }}<small v-if="row.baselineAmount != null" class="cq-krw">{{ krw(row.baselineAmount) }}</small><small v-if="row.baseline">{{ kind[row.baseline.effective?.kind] || '가격 구분 미확인' }} · {{ freshness[row.baseline.freshness] || '확인 시각 미확인' }}</small></td>
                  <td><b>{{ price(row.amount) }}</b><small v-if="row.amount != null" class="cq-krw">{{ krw(row.amount) }}</small><small v-if="row.offer">{{ kind[row.offer.effective?.kind] || '가격 구분 미확인' }} · {{ freshness[row.offer.freshness] || '확인 시각 미확인' }}</small><small v-if="row.offer?.effective?.assumptions?.length">{{ row.offer.effective.assumptions.join(' · ') }}</small></td>
                  <td><template v-if="row.rate == null"><span>산출 불가</span><small>{{ row.reason }}</small></template><b v-else class="cq-market-rate">{{ rate(row.rate) }}% {{ row.rate < 0 ? '높음' : '할인' }}</b></td>
                  <td>
                    <template v-if="row.offer"><small>약정 · {{ marketDate(row.offer) }}</small><button v-if="row.offer.observationId" type="button" class="mv-btn" :data-observation="`spring-${row.offer.observationId}-${row.offer.effective?.normalizationId ?? 'none'}`" @click="openObservation(`spring-${row.offer.observationId}-${row.offer.effective?.normalizationId ?? 'none'}`, null, $event.currentTarget)">상세·근거</button></template>
                    <template v-if="row.baseline"><small>온디맨드 · {{ marketDate(row.baseline) }}</small><button v-if="row.baseline.observationId" type="button" class="mv-btn" :data-observation="`spring-${row.baseline.observationId}-${row.baseline.effective?.normalizationId ?? 'none'}`" @click="openObservation(`spring-${row.baseline.observationId}-${row.baseline.effective?.normalizationId ?? 'none'}`, null, $event.currentTarget)">상세·근거</button></template>
                    <template v-if="!row.offer && !row.baseline">데이터 없음</template>
                  </td>
                </tr></template>
              </template>
            </tbody>
          </table>
        </div>
        <div class="cq-market-pagination"><span>상품 {{ page * pageSize + 1 }}–{{ Math.min((page + 1) * pageSize, all.length) }} / {{ all.length }}개</span><button type="button" class="mv-btn" data-prev :disabled="page === 0" @click="page--">이전</button><button type="button" class="mv-btn" data-next :disabled="(page + 1) * pageSize >= all.length" @click="page++">다음</button></div>
      </template>
    </div>
  </template>
</template>
