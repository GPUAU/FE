<script setup>
import { computed, ref } from 'vue';
import EvidenceSection from './EvidenceSection.vue';
import EvidenceSources from './EvidenceSources.vue';
import FxPrice from '../FxPrice.vue';
import { apiPost } from '../../api/client.js';
import { contractPriceKind, isNumeric, kstTime } from '../../lib/format.js';
import { fxRequest } from '../../lib/spring-operations.js';

const props = defineProps({data: { type: Object, required: true }});
const d = computed(() => props.data.observation);
const offer = computed(() => props.data.detail?.offer);
const title = computed(() => offer.value ? [offer.value.providerName, offer.value.modelName, offer.value.product?.originalProductName].filter(Boolean).join(' · ') : '수집 가격 상세');

const componentNames = { HOURLY_RATE: '시간당 이용 요금', UPFRONT_FEE: '선납금', COMMITMENT_TOTAL: '약정 총액', LIST_PRICE: '표시 가격', DISCOUNT_RATE: '할인율', RANGE_MIN: '가격 범위 최솟값', RANGE_MAX: '가격 범위 최댓값' };
const timeUnits = { HOUR: '시간', HRS: '시간', MONTH: '월', YEAR: '년', TERM: '약정기간' };
const priceScopes = { GPU: 'GPU 1개', PER_GPU: 'GPU 1개', INSTANCE: '인스턴스 1대', PER_INSTANCE: '인스턴스 1대', NODE: '노드 1대', PER_NODE: '노드 1대' };
const number = n => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 10 });
const fees = computed(() => {
  if (!d.value.components?.length) return [['가격 확인', '출처 원문에서 요금을 확인해 주세요.']];
  return d.value.components.map(c => {
    let text = '금액 미확인';
    if (isNumeric(c.amount)) {
      text = [number(c.amount), c.currency, timeUnits[c.timeUnit] && '/ ' + timeUnits[c.timeUnit],
        priceScopes[c.appliesTo] && '· ' + priceScopes[c.appliesTo] + ' 기준'].filter(Boolean).join(' ');
    } else if (isNumeric(c.discountRate)) text = number(Number(c.discountRate) * 100) + '%';
    return [componentNames[c.type] || '원본 요금', text];
  });
});
const formula = computed(() => {
  const components = d.value.components || [], c = components[0];
  const gpus = Number(offer.value?.product?.gpuCount);
  if (components.length === 1 && c.type === 'HOURLY_RATE' && c.currency === 'USD' && c.timeUnit === 'HOUR' &&
      isNumeric(c.amount) && gpus > 0 && ['INSTANCE','PER_INSTANCE','NODE','PER_NODE'].includes(c.appliesTo)) {
    return '1대의 시간당 요금 ' + number(c.amount) + ' USD를 GPU ' + gpus + '개로 나눈 금액입니다.';
  }
  return d.value.normalizationExplanation?.formulaDescription || props.data.detail?.normalizationExplanation?.formulaDescription || 'GPU 1개를 1시간 사용하는 요금으로 환산합니다.';
});
const fields = computed(() => [
  ['가격 구분', contractPriceKind[d.value.priceCertainty]], ['자료 수집일 · 한국시간', kstTime(d.value.collectedAt)],
  ['요금 적용 시작일 · 한국시간', kstTime(d.value.effectiveFrom)],
  ['GPU 수', offer.value?.product?.gpuCount == null ? null : offer.value.product.gpuCount + '개'],
  ['가격 환산 방법', formula.value], ['금액 저장·표시 기준', d.value.normalizationExplanation?.precisionPolicy || props.data.detail?.normalizationExplanation?.precisionPolicy],
]);

const rate = ref(''), busy = ref(false), status = ref('');
const unavailable = computed(() => props.data.normalizationId === 'none');
async function recalculate() {
  if (busy.value || unavailable.value) return;
  busy.value = true;
  status.value = '재계산 중입니다.';
  try {
    const request = fxRequest(props.data.observationId, props.data.normalizationId, rate.value);
    const result = await apiPost('/api/v1/exchange-rate-simulations', request);
    const first = result.items[0];
    status.value = first?.status === 'OK'
      ? '환산 단가 ' + Number(first.krwPerGpuHour).toLocaleString('ko-KR', { maximumFractionDigits: 6 }) + '원/GPU·시간 · 적용 환율 ' + request.krwPerUsd + '원/USD · 저장하지 않음'
      : '환산 불가: ' + (first?.reason || '결과가 없습니다.');
  } catch (error) { status.value = '재계산 실패: ' + error.message; }
  finally { busy.value = false; }
}
</script>

<template>
  <div class="mv">
    <p class="mv-eyebrow">계약 요금·가격 출처</p><h2 id="evidenceTitle">{{ title }}</h2>
    <div class="mv-detailhero"><strong><FxPrice v-if="d.effective?.amount != null" :usd="d.effective.amount" /><template v-else>환산 가격 미확보</template></strong><p class="mv-detail-unit">GPU 1개·1시간 기준</p></div>
    <EvidenceSection title="사업자가 공개한 요금" :fields="fees" />
    <EvidenceSection title="수집 시점과 환산 기준" :fields="fields" />
    <details class="mv-note"><summary>사업자 요금 원문 보기</summary><p>{{ d.rawPriceText || '원문 미확보' }}</p></details>
    <section class="mv-detail-section"><h3>가격 출처</h3><EvidenceSources observation :sources="d.evidence || []" :offer="offer" :pricing-url="data.pricingUrl" /></section>
    <section v-if="data.pricingUrl == null" class="mv-detail-section">
      <h3>원화 요금 계산</h3><p>원/달러 환율을 입력하면 GPU 1개·1시간 요금을 원화로 계산합니다.</p>
      <form id="springFxForm" @submit.prevent="recalculate">
        <label>1달러당 원화 금액<input id="springFxInput" v-model="rate" type="number" min="0.000001" step="0.000001" required></label>
        <button class="mv-btn" type="submit" :disabled="unavailable || busy">원화로 계산</button>
      </form>
      <p id="springFxResult" role="status">{{ status || (unavailable ? '환산 기준이 확보되지 않아 계산할 수 없습니다.' : '적용할 환율을 입력해 주세요.') }}</p>
    </section>
  </div>
</template>
