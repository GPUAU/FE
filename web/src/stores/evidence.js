// 가격 상세·근거 창 (기존 market-erd.js showMarketOffer, erd-preview.js showSpringObservation).
// 화면 어디서든 data-market-offer / data-observation 단추를 누르면 연다.
import { reactive } from 'vue';
import { requestJson } from '../api/client.js';
import { fetchMarketOffer } from '../lib/spring-market-client.js';

export const evidence = reactive({ open: false, kind: '', loading: false, error: '', data: null, request: null });
let ticket = 0, trigger = null;

export async function openOffer(offerId, from = document.activeElement) {
  const mine = ++ticket;
  trigger = from;
  Object.assign(evidence, { open: true, kind: 'offer', loading: true, error: '', data: null, request: { offerId } });
  try {
    const detail = await fetchMarketOffer(requestJson, offerId);
    if (mine === ticket && evidence.open) Object.assign(evidence, { loading: false, data: { detail, offerId } });
  } catch (error) {
    if (mine === ticket && evidence.open) Object.assign(evidence, { loading: false, error: error.message });
  }
}

/** id: 'spring-<observationId>-<normalizationId|none>' 또는 관측 번호 */
export async function openObservation(id, pricingUrl = null, from = document.activeElement) {
  const mine = ++ticket;
  trigger = from;
  const text = String(id);
  const [, observationId, normalizationId = 'none'] = text.startsWith('spring-') ? text.split('-') : ['', text, 'none'];
  Object.assign(evidence, { open: true, kind: 'observation', loading: true, error: '', data: null, request: { id, pricingUrl } });
  try {
    const query = normalizationId !== 'none' ? '?normalizationId=' + encodeURIComponent(normalizationId) : '';
    const envelope = await requestJson('/api/v1/market/observations/' + encodeURIComponent(observationId) + query);
    if (!envelope.isSuccess) throw new Error(envelope.message || '조회 실패');
    const observation = envelope.result;
    const detail = await fetchMarketOffer(requestJson, observation.offerId).catch(() => null);
    if (mine === ticket && evidence.open) Object.assign(evidence, { loading: false, data: { observation, detail, observationId, normalizationId, pricingUrl } });
  } catch (error) {
    if (mine === ticket && evidence.open) Object.assign(evidence, { loading: false, error: error.message });
  }
}

export function retryEvidence() {
  const request = evidence.request;
  if (evidence.kind === 'offer') openOffer(request.offerId, trigger);
  else openObservation(request.id, request.pricingUrl, trigger);
}

export function closeEvidence() {
  ticket++;
  evidence.open = false;
  trigger?.focus?.({ preventScroll: true });
}

/** 문서 전체 클릭 위임: 표가 v-html 이든 템플릿이든 같은 속성으로 연다 */
export function installEvidenceClicks() {
  document.addEventListener('click', event => {
    const offer = event.target.closest('[data-market-offer]');
    if (offer) { openOffer(offer.dataset.marketOffer, offer); return; }
    const observation = event.target.closest('[data-observation]');
    if (observation) openObservation(observation.dataset.observation, observation.getAttribute('data-history-pricing-url'), observation);
  });
}
