<script setup>
import { computed, ref } from 'vue';
import { kstTime, valueOrUnknown } from '../../lib/format.js';
import { safeSourceUrl } from '../../lib/fx.js';
import { copyArchiveSku, priceEvidenceLink } from '../../lib/official-pricing-links.js';

const props = defineProps({
  sources: { type: Array, default: () => [] },
  offer: { type: Object, default: null },
  pricingUrl: { type: String, default: null },
  observation: Boolean,
});

const sourceNames = { aws_ec2_pricing_api: 'AWS EC2 공식 요금 API', aws_ec2_spot_api: 'AWS EC2 스팟 요금 API', azure_retail_prices_api: 'Azure 공식 소매 요금 API' };
const roles = { PRIMARY: '사업자 원문', SPEC: '상품 사양', AGGREGATOR: '가격 집계 자료', ARCHIVE: '과거 저장 자료' };
const rows = computed(() => props.sources.map(source => ({
  source,
  name: valueOrUnknown((props.observation && sourceNames[source.sourceName]) || source.sourceName),
  role: props.observation ? roles[source.role] : valueOrUnknown(source.role),
  link: priceEvidenceLink(source, props.offer, props.pricingUrl),
})));

const copied = ref({});
async function copySku(sku, index) {
  copied.value[index] = await copyArchiveSku(sku);
}
</script>

<template>
  <div v-for="({ source, name, role, link }, index) in rows" :key="index" class="mv-evidence-match">
    <b>{{ name }}</b>
    <p>
      <template v-if="link && safeSourceUrl(link.url)">
        <a :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }} ↗</a>
        <template v-if="link.guide">
          <button class="mv-btn" type="button" @click="copySku(link.guide.sku, index)">상품명 복사</button>
          <span role="status">{{ copied[index] }}</span><br>
          원문에서 <strong>{{ link.guide.sku }}</strong>를 검색한 뒤, 같은 상품의 <code>{{ link.guide.field }}</code>에서 {{ link.guide.contract }} 시간당 요금을 확인하세요.
          <template v-if="link.guide.calculation"><br>{{ link.guide.calculation }}</template>
        </template>
      </template>
      <template v-else>출처 주소 미확인</template>
      <template v-if="role"> · {{ role }}</template>
    </p>
    <small>{{ observation ? '자료 확보' : '근거 확보' }} {{ kstTime(source.capturedAt) }}<template v-if="source.primaryVerified === true"> · {{ observation ? '공식 출처 확인됨' : '공식 검증 확인됨' }}</template><template v-else-if="source.primaryVerified === false"> · {{ observation ? '공식 출처 확인 필요' : '공식 검증 미확인' }}</template></small>
  </div>
  <a v-if="!rows.length && safeSourceUrl(pricingUrl)" :href="pricingUrl" target="_blank" rel="noopener noreferrer">사업자 공식 가격표 ↗</a>
  <p v-else-if="!rows.length">{{ observation ? '출처 미확보' : '연결된 출처가 없습니다.' }}</p>
</template>
