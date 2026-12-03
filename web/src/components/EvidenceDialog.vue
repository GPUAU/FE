<script setup>
// 가격 상세·근거 창 (기존 index-erd.html #evidenceDialog + showMarketOffer / showSpringObservation)
import { computed, nextTick, ref, watch } from 'vue';
import { apiPost } from '../api/client.js';
import { contractPriceKind, esc, escOrUnknown as mv, kstTime as mtime, marketCertainty, marketDisclosure, marketExclusions, marketFieldLabels, marketFreshness, marketPayment, safeLink } from '../lib/format.js';
import { fxPriceHtml } from '../lib/fx-html.js';
import { priceEvidenceLink, priceEvidenceMarkup } from '../lib/official-pricing-links.js';
import { mapMarketOffer } from '../lib/spring-market-client.js';
import { fxRequest } from '../lib/spring-operations.js';
import { closeEvidence, evidence, openObservation, retryEvidence } from '../stores/evidence.js';

const dialog = ref(null);

watch(() => evidence.open, async open => {
  await nextTick();
  if (open && !dialog.value.open) dialog.value.showModal();
  if (!open && dialog.value.open) dialog.value.close();
  if (open) dialog.value.scrollTop = 0;
});
watch(() => evidence.data, () => { nextTick(() => { if (dialog.value) dialog.value.scrollTop = 0; }); });

const section = (title, fields) => `<section class="mv-detail-section"><h3>${title}</h3><dl>${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl></section>`;
const evidenceList = (items, render) => items.map(source => `<div class="mv-evidence-match"><b>${mv(source.sourceName)}</b><p>${render(source)} · ${mv(source.role)}</p><small>근거 확보 ${mtime(source.capturedAt)}${source.primaryVerified === true ? ' · 공식 검증 확인됨' : source.primaryVerified === false ? ' · 공식 검증 미확인' : ''}</small></div>`).join('') || '<p>연결된 출처가 없습니다.</p>';

function specSourceLinks(items) {
  const sources = new Map();
  for (const item of items || []) {
    let url;
    try { url = new URL(item?.evidence?.sourceUrl); } catch { continue; }
    if (!['https:', 'http:'].includes(url.protocol)) continue;
    const href = url.href;
    url.hash = '';
    if (!sources.has(url.href)) sources.set(url.href, { href, host: url.hostname, fields: new Set() });
    const field = item.attributeName || '';
    const key = field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    if (field) sources.get(url.href).fields.add(marketFieldLabels[key] || field);
  }
  if (!sources.size) return '';
  const links = [...sources.values()];
  if (links.length === 1) return `<p class="mv-note">${safeLink(links[0].href, '상품 사양 출처')}</p>`;
  const rows = links.map(({ href, host, fields }, index) => `<li>${safeLink(href, `출처 ${index + 1} · ${host}`)} ${esc([...fields].join(' · '))}</li>`).join('');
  return `<details class="mv-note"><summary>상품 사양 출처 (${links.length}개)</summary><ul>${rows}</ul></details>`;
}

function offerHtml({ detail, offerId }) {
  const offer = detail.offer, product = offer.product || {}, contract = offer.contract || {};
  const observation = offer.lastSuccessfulObservation, row = mapMarketOffer(offer);
  const render = source => priceEvidenceMarkup(priceEvidenceLink(source, offer), esc);
  const status = offer.latestCheck, explanation = detail.normalizationExplanation;
  return `<div class="mv"><p class="mv-eyebrow">상품·계약·관측 근거</p><h2 id="evidenceTitle">${esc(offer.providerName)} · ${esc(offer.modelName)}</h2><div class="mv-detailhero"><h3>${mv(row.product)}</h3><p>오퍼 ${esc(offerId)} · ${mv(offer.providerType)} · ${mv(product.countryCode)} / ${mv(product.regionCode)}</p><strong>${fxPriceHtml(row.price)}</strong><p class="mv-detail-unit">GPU 1개·1시간 기준</p></div>
    ${section('상품 구성', [['상품명·SKU', mv(product.originalProductName) + ' / ' + mv(product.sku)], ['원본 모델명', mv(product.originalModelName)], ['시스템·서비스', mv(product.systemType) + ' / ' + mv(product.serviceOption)], ['GPU 수 / GPU당 VRAM(GB)', mv(product.gpuCount) + ' / ' + mv(product.vramGbPerGpu)], ['vCPU / RAM(GB)', mv(product.vcpuCount) + ' / ' + mv(product.ramGb)], ['스토리지', mv(product.storageDescription)], ['연결 정보', mv(product.intraNodeInterconnect) + ' / ' + mv(product.interNodeNetwork)], ['구성 범위·버전', mv(product.specScope) + ' / ' + mv(product.configurationVersion)]])}
    ${section('계약과 공개 상태', [['계약 상품', mv(contract.productType)], ['약정기간', contract.months == null ? (contract.type === 'ON_DEMAND' || contract.type === 'SPOT' ? '기간 약정 없음' : '미확인') : esc(contract.months) + '개월'], ['지불 방식', mv(marketPayment[contract.paymentOption])], ['최소 물량', mv(contract.minimumQuantity) + ' / ' + mv(contract.minimumQuantityUnit)], ['최근 가격 공개 상태', mv(marketDisclosure[row.disclosure])], ['최근 확인', mtime(status?.checkedAt) + ' · ' + mv(status?.processingStatus)], ['최신성', mv(marketFreshness[row.freshness])], ['동일 조건 집계', row.eligible ? '집계 대상' : esc(row.excludedReasons.map(reason => marketExclusions[reason] || reason).join(' · ') || '미확인')]])}
    ${section('마지막 성공 관측', [['가격 원문', mv(observation?.rawPriceText)], ['실제 수집 시각', mtime(row.collected)], ['가격 적용 시작', mtime(observation?.effectiveFrom)], ['가격 구분', mv(marketCertainty[row.certainty])], ['명목 USD / GPU·시간', fxPriceHtml(observation?.nominal?.amount)], ['정규화 산식', mv(explanation?.formulaDescription)], ['가격 환산·표시 기준', 'GPU 1개를 1시간 사용하는 요금으로 환산합니다.<br>' + mv(explanation?.precisionPolicy)]])}
    ${observation?.components?.length ? `<section class="mv-detail-section"><h3>원본 가격 구성요소</h3><ul>${observation.components.map(component => `<li>${mv(component.type)} · ${mv(component.amount ?? component.discountRate)} ${mv(component.currency)} / ${mv(component.timeUnit)} · ${mv(component.appliesTo)}</li>`).join('')}</ul></section>` : ''}
    <section class="mv-detail-section"><h3>가격 관측 출처</h3>${evidenceList(observation?.evidence || [], render)}</section>
    ${offer.latestDisclosure?.evidence?.length ? `<details class="mv-note"><summary>최근 공개 상태 출처</summary>${evidenceList(offer.latestDisclosure.evidence, render)}</details>` : ''}
    ${specSourceLinks(detail.specEvidence)}
    ${row.observation ? `<button class="mv-btn primary" id="mvOfferObservation" data-open-observation="${esc(row.observation)}">정규화 관측·환율 재계산 ↗</button>` : ''}
    </div>`;
}

const sourceNames = { aws_ec2_pricing_api: 'AWS EC2 공식 요금 API', aws_ec2_spot_api: 'AWS EC2 스팟 요금 API', azure_retail_prices_api: 'Azure 공식 소매 요금 API' };
const roles = { PRIMARY: '사업자 원문', SPEC: '상품 사양', AGGREGATOR: '가격 집계 자료', ARCHIVE: '과거 저장 자료' };
const componentNames = { HOURLY_RATE: '시간당 이용 요금', UPFRONT_FEE: '선납금', COMMITMENT_TOTAL: '약정 총액', LIST_PRICE: '표시 가격', DISCOUNT_RATE: '할인율', RANGE_MIN: '가격 범위 최솟값', RANGE_MAX: '가격 범위 최댓값' };
const timeUnits = { HOUR: '시간', HRS: '시간', MONTH: '월', YEAR: '년', TERM: '약정기간' };
const priceScopes = { GPU: 'GPU 1개', PER_GPU: 'GPU 1개', INSTANCE: '인스턴스 1대', PER_INSTANCE: '인스턴스 1대', NODE: '노드 1대', PER_NODE: '노드 1대' };
const historyAnchor = url => url ? safeLink(url, '사업자 공식 가격표') : '공식 가격표 미확인';

function observationHtml({ observation: d, detail, pricingUrl, normalizationId }) {
  const none = normalizationId === 'none';
  const offer = detail?.offer;
  const title = offer ? [offer.providerName, offer.modelName, offer.product?.originalProductName].filter(Boolean).join(' · ') : '수집 가격 상세';
  const list = (d.evidence || []).map(e => `<div class="mv-evidence-match"><b>${esc(sourceNames[e.sourceName] || e.sourceName)}</b><p>${priceEvidenceMarkup(priceEvidenceLink(e, offer, pricingUrl), esc)}${roles[e.role] ? ' · ' + roles[e.role] : ''}</p><small>자료 확보 ${mtime(e.capturedAt)}${e.primaryVerified === true ? ' · 공식 출처 확인됨' : e.primaryVerified === false ? ' · 공식 출처 확인 필요' : ''}</small></div>`).join('');
  const componentFields = (d.components || []).map(c => {
    const amount = c.amount == null || !Number.isFinite(Number(c.amount)) ? null : Number(c.amount).toLocaleString('ko-KR', { maximumFractionDigits: 10 });
    const discount = c.discountRate == null || !Number.isFinite(Number(c.discountRate)) ? null : Number(c.discountRate) * 100;
    const value = amount == null ? (discount == null ? '금액 미확인' : esc(discount) + '%') : [esc(amount), ' ' + esc(c.currency || ''), timeUnits[c.timeUnit] ? ' / ' + timeUnits[c.timeUnit] : '', priceScopes[c.appliesTo] ? ' · ' + priceScopes[c.appliesTo] + ' 기준' : ''].join('');
    return [componentNames[c.type] || '원본 요금', value];
  });
  const hourly = (d.components || []).filter(c => c.type === 'HOURLY_RATE' && c.currency === 'USD' && c.timeUnit === 'HOUR');
  const gpuCount = Number(offer?.product?.gpuCount);
  const simpleHourly = hourly.length === 1 && d.components.length === 1 && Number.isFinite(Number(hourly[0].amount)) && gpuCount > 0 && ['INSTANCE', 'PER_INSTANCE', 'NODE', 'PER_NODE'].includes(hourly[0].appliesTo);
  const formula = simpleHourly
    ? `1대의 시간당 요금 ${Number(hourly[0].amount).toLocaleString('ko-KR', { maximumFractionDigits: 10 })} USD를 GPU ${gpuCount}개로 나눈 금액입니다.`
    : d.normalizationExplanation?.formulaDescription || detail?.normalizationExplanation?.formulaDescription || 'GPU 1개를 1시간 사용하는 요금으로 환산합니다.';
  return `<div class="mv"><p class="mv-eyebrow">계약 요금·가격 출처</p><h2 id="evidenceTitle">${esc(title)}</h2>
    <div class="mv-detailhero"><strong>${d.effective?.amount == null ? '환산 가격 미확보' : fxPriceHtml(d.effective.amount)}</strong><p class="mv-detail-unit">GPU 1개·1시간 기준</p></div>
    ${section('사업자가 공개한 요금', componentFields.length ? componentFields : [['가격 확인', '출처 원문에서 요금을 확인해 주세요.']])}
    ${section('수집 시점과 환산 기준', [
      ['가격 구분', esc(contractPriceKind[d.priceCertainty] || '미확인')],
      ['자료 수집일 · 한국시간', mtime(d.collectedAt)],
      ['요금 적용 시작일 · 한국시간', mtime(d.effectiveFrom)],
      ['GPU 수', offer?.product?.gpuCount == null ? '미확인' : esc(offer.product.gpuCount) + '개'],
      ['가격 환산 방법', mv(formula)],
      ['금액 저장·표시 기준', mv(d.normalizationExplanation?.precisionPolicy || detail?.normalizationExplanation?.precisionPolicy)],
    ])}
    <details class="mv-note"><summary>사업자 요금 원문 보기</summary><p>${esc(d.rawPriceText || '원문 미확보')}</p></details>
    <section class="mv-detail-section"><h3>가격 출처</h3>${list || (pricingUrl ? historyAnchor(pricingUrl) : '<p>출처 미확보</p>')}</section>
    ${pricingUrl == null ? `<section class="mv-detail-section"><h3>원화 요금 계산</h3><p>원/달러 환율을 입력하면 GPU 1개·1시간 요금을 원화로 계산합니다.</p><form id="springFxForm"><label>1달러당 원화 금액<input id="springFxInput" type="number" min="0.000001" step="0.000001" required></label><button class="mv-btn" type="submit" ${none ? 'disabled' : ''}>원화로 계산</button></form><p id="springFxResult" role="status">${none ? '환산 기준이 확보되지 않아 계산할 수 없습니다.' : '적용할 환율을 입력해 주세요.'}</p></section>` : ''}</div>`;
}

const html = computed(() => {
  if (evidence.loading) return `<div class="mv"><h2 id="evidenceTitle">${evidence.kind === 'offer' ? '상품 상세·가격 근거' : '가격 관측 근거'}</h2><p role="status">${evidence.kind === 'offer' ? '상품을 불러오는 중입니다.' : '근거 조회 중입니다.'}</p></div>`;
  if (evidence.error) return '';
  if (!evidence.data) return '';
  return evidence.kind === 'offer' ? offerHtml(evidence.data) : observationHtml(evidence.data);
});
let fxBusy = false;
async function recalc(form) {
  const out = form.parentElement.querySelector('#springFxResult'), button = form.querySelector('button');
  if (fxBusy || button.disabled) return;
  fxBusy = true;
  button.disabled = true;
  out.textContent = '재계산 중입니다.';
  try {
    const request = fxRequest(evidence.data.observationId, evidence.data.normalizationId, form.querySelector('#springFxInput').value);
    const result = await apiPost('/api/v1/exchange-rate-simulations', request);
    const item = result.items[0];
    out.textContent = item?.status === 'OK'
      ? `환산 단가 ${Number(item.krwPerGpuHour).toLocaleString('ko-KR', { maximumFractionDigits: 6 })}원/GPU·시간 · 적용 환율 ${request.krwPerUsd}원/USD · 저장하지 않음`
      : `환산 불가: ${item?.reason || '결과가 없습니다.'}`;
  } catch (error) {
    out.textContent = '재계산 실패: ' + error.message;
  } finally {
    fxBusy = false;
    button.disabled = evidence.data?.normalizationId === 'none';
  }
}
function bodyClick(event) {
  const button = event.target.closest('[data-open-observation]');
  if (button) openObservation(button.dataset.openObservation, null, button);
}
function backdropClick(event) {
  if (event.target !== dialog.value) return;
  const r = dialog.value.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeEvidence();
}
function onCancel(event) { event.preventDefault(); closeEvidence(); }
</script>

<template>
  <dialog id="evidenceDialog" ref="dialog" class="evidence-dialog mv-dialog" aria-labelledby="evidenceTitle" @click="backdropClick" @cancel="onCancel">
    <div class="evidence-head"><span class="eyebrow">가격 상세·출처</span><button id="evidenceClose" class="btn" type="button" aria-label="근거 닫기" @click="closeEvidence">✕</button></div>
    <div v-if="evidence.error && evidence.kind === 'offer'" id="evidenceBody"><div class="mv"><h2 id="evidenceTitle">상품 상세·가격 근거</h2><p role="alert">{{ evidence.error }}</p><button id="mvOfferRetry" class="mv-btn" type="button" @click="retryEvidence">다시 불러오기</button></div></div>
    <div v-else-if="evidence.error" id="evidenceBody">관측 출처 조회 실패: {{ evidence.error }}</div>
    <div v-else id="evidenceBody" @click="bodyClick" @submit.prevent="recalc($event.target)" v-html="html"></div>
  </dialog>
</template>
