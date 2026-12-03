<script setup>
import { computed } from 'vue';
import EvidenceSources from './EvidenceSources.vue';
import EvidenceSection from './EvidenceSection.vue';
import FxPrice from '../FxPrice.vue';
import { kstTime, marketCertainty, marketDisclosure, marketExclusions, marketFieldLabels, marketFreshness, marketPayment, valueOrUnknown as val } from '../../lib/format.js';
import { safeSourceUrl } from '../../lib/fx.js';
import { mapMarketOffer } from '../../lib/spring-market-client.js';
import { openObservation } from '../../stores/evidence.js';

const props = defineProps({ data: { type: Object, required: true } });
const offer = computed(() => props.data.detail.offer);
const row = computed(() => mapMarketOffer(offer.value));
const observation = computed(() => offer.value.lastSuccessfulObservation);
const pair = (a, b) => [val(a), val(b)].join(' / ');
const configuration = computed(() => {
  const p = offer.value.product || {};
  return [
    ['상품명·SKU', pair(p.originalProductName, p.sku)], ['원본 모델명', p.originalModelName],
    ['시스템·서비스', pair(p.systemType, p.serviceOption)], ['GPU 수 / GPU당 VRAM(GB)', pair(p.gpuCount, p.vramGbPerGpu)],
    ['vCPU / RAM(GB)', pair(p.vcpuCount, p.ramGb)], ['스토리지', p.storageDescription],
    ['연결 정보', pair(p.intraNodeInterconnect, p.interNodeNetwork)], ['구성 범위·버전', pair(p.specScope, p.configurationVersion)],
  ];
});
const contractFields = computed(() => {
  const contract = offer.value.contract || {}, status = offer.value.latestCheck;
  const duration = contract.months == null
    ? (['ON_DEMAND','SPOT'].includes(contract.type) ? '기간 약정 없음' : '미확인')
    : contract.months + '개월';
  return [
    ['계약 상품', contract.productType], ['약정기간', duration], ['지불 방식', marketPayment[contract.paymentOption]],
    ['최소 물량', pair(contract.minimumQuantity, contract.minimumQuantityUnit)], ['최근 가격 공개 상태', marketDisclosure[row.value.disclosure]],
    ['최근 확인', kstTime(status?.checkedAt) + ' · ' + val(status?.processingStatus)], ['최신성', marketFreshness[row.value.freshness]],
    ['동일 조건 집계', row.value.eligible ? '집계 대상' : row.value.excludedReasons.map(reason => marketExclusions[reason] || reason).join(' · ')],
  ];
});
const observationFields = computed(() => [
  ['가격 원문', observation.value?.rawPriceText], ['실제 수집 시각', kstTime(row.value.collected)],
  ['가격 적용 시작', kstTime(observation.value?.effectiveFrom)], ['가격 구분', marketCertainty[row.value.certainty]],
]);
const specSources = computed(() => {
  const links = new Map();
  for (const item of props.data.detail.specEvidence || []) {
    const href = safeSourceUrl(item.evidence?.sourceUrl);
    if (!href) continue;
    const url = new URL(href);
    url.hash = '';
    if (!links.has(url.href)) links.set(url.href, { href, host: url.hostname, fields: new Set() });
    const field = item.attributeName;
    if (field) {
      const key = field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
      links.get(url.href).fields.add(marketFieldLabels[key] || field);
    }
  }
  return [...links.values()];
});
</script>

<template>
  <div class="mv">
    <p class="mv-eyebrow">상품·계약·관측 근거</p><h2 id="evidenceTitle">{{ offer.providerName }} · {{ offer.modelName }}</h2>
    <div class="mv-detailhero">
      <h3>{{ val(row.product) }}</h3>
      <p>오퍼 {{ data.offerId }} · {{ val(offer.providerType) }} · {{ pair(offer.product?.countryCode, offer.product?.regionCode) }}</p>
      <strong><FxPrice :usd="row.price" /></strong><p class="mv-detail-unit">GPU 1개·1시간 기준</p>
    </div>
    <EvidenceSection title="상품 구성" :fields="configuration" />
    <EvidenceSection title="계약과 공개 상태" :fields="contractFields" />
    <EvidenceSection title="마지막 성공 관측" :fields="observationFields">
      <div><dt>명목 USD / GPU·시간</dt><dd><FxPrice :usd="observation?.nominal?.amount" /></dd></div>
      <div><dt>정규화 산식</dt><dd>{{ val(data.detail.normalizationExplanation?.formulaDescription) }}</dd></div>
      <div><dt>가격 환산·표시 기준</dt><dd>GPU 1개를 1시간 사용하는 요금으로 환산합니다.<br>{{ val(data.detail.normalizationExplanation?.precisionPolicy) }}</dd></div>
    </EvidenceSection>
    <section v-if="observation?.components?.length" class="mv-detail-section"><h3>원본 가격 구성요소</h3><ul>
      <li v-for="(c, i) in observation.components" :key="i">{{ val(c.type) }} · {{ val(c.amount ?? c.discountRate) }} {{ val(c.currency) }} / {{ val(c.timeUnit) }} · {{ val(c.appliesTo) }}</li>
    </ul></section>
    <section class="mv-detail-section"><h3>가격 관측 출처</h3><EvidenceSources :sources="observation?.evidence || []" :offer="offer" /></section>
    <details v-if="offer.latestDisclosure?.evidence?.length" class="mv-note"><summary>최근 공개 상태 출처</summary><EvidenceSources :sources="offer.latestDisclosure.evidence" :offer="offer" /></details>
    <p v-if="specSources.length === 1" class="mv-note"><a :href="specSources[0].href" target="_blank" rel="noopener noreferrer">상품 사양 출처 ↗</a></p>
    <details v-else-if="specSources.length" class="mv-note"><summary>상품 사양 출처 ({{ specSources.length }}개)</summary><ul>
      <li v-for="(link, i) in specSources" :key="link.href"><a :href="link.href" target="_blank" rel="noopener noreferrer">출처 {{ i + 1 }} · {{ link.host }} ↗</a> {{ [...link.fields].join(' · ') }}</li>
    </ul></details>
    <button v-if="row.observation" id="mvOfferObservation" class="mv-btn primary" type="button" @click="openObservation(row.observation, null, $event.currentTarget)">정규화 관측·환율 재계산 ↗</button>
  </div>
</template>
