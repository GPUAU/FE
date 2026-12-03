// Spring /api/v1 카탈로그·오퍼를 화면 공통 행 형식으로 바꾼다.
// 기존 spring-legacy-bridge.js(springLegacyData) · comparison-v02.js(cpSpringRows) 를 옮겼다.
import { requestJson } from '../api/client.js';
import { fetchMarketCatalog, fetchMarketOffers, mapMarketOffer } from './spring-market-client.js';
import { marketCertainty, marketExclusions, marketPayment } from './format.js';

export function springRows(rawOffers, model) {
  return rawOffers.map(raw => {
    const row = mapMarketOffer(raw), p = row.configuration, c = row.contractInfo;
    return {
      model_name: row.model, provider_name: row.provider, provider_id: row.providerId,
      provider_type: { GENERAL_CLOUD: 'hyperscaler', GPU_SPECIALIST: 'neocloud' }[row.providerType] || 'unknown',
      provider_product_name: p.originalProductName,
      generation: model?.generation, original_product_name: row.product, product_id: row.productId, offer_id: row.id,
      region_code: row.region, country_code: row.country, gpu_count: row.gpus, system_type: p.systemType?.toLowerCase(),
      service_option: p.serviceOption?.toLowerCase(), intra_node_interconnect: p.intraNodeInterconnect,
      vcpu_count: p.vcpuCount, ram_gb: p.ramGb, vram_gb_per_gpu: p.vramGbPerGpu, storage_description: p.storageDescription,
      inter_node_network: p.interNodeNetwork, contract_product_type: row.contract, contract_type: c.type?.toLowerCase(),
      commitment_months: c.months, payment_option: marketPayment[c.paymentOption], display_price: row.price,
      collected_at: row.collected, price_certainty: marketCertainty[row.certainty],
      result_status: row.price != null ? '환산 성공' : '환산 불가', observation_id: raw.lastSuccessfulObservation?.observationId,
      source_url: row.source, spring: true, group: row.group, eligible: row.eligible,
      excluded_reasons: row.excludedReasons,
      comparison_reasons: { strict: row.excludedReasons.map(reason => marketExclusions[reason] || reason) },
    };
  });
}

let catalogPending = null;
export function marketCatalog() {
  if (!catalogPending) {
    const pending = fetchMarketCatalog(requestJson);
    pending.catch(() => { if (catalogPending === pending) catalogPending = null; });
    catalogPending = pending;
  }
  return catalogPending;
}

const offersByModel = new Map();
/** 한 모델의 전체 오퍼(오래된 관측 포함)를 공통 행으로 */
export function modelRows(model) {
  if (!offersByModel.has(model.id)) {
    const pending = fetchMarketOffers(requestJson, { modelId: model.id, includeStale: 'true' }).then(raw => springRows(raw, model));
    pending.catch(() => { if (offersByModel.get(model.id) === pending) offersByModel.delete(model.id); });
    offersByModel.set(model.id, pending);
  }
  return offersByModel.get(model.id);
}

let allPending = null;
/** {market:{models, providers}, comparison:{candidates}} — 홈·카탈로그·사업자 비교가 함께 쓴다. */
export function marketSnapshot() {
  if (!allPending) {
    const pending = marketCatalog().then(async catalog => {
      const perModel = await Promise.all(catalog.models.map(modelRows));
      return {
        catalog,
        market: { models: catalog.models.map(item => item.name), providers: Object.fromEntries(catalog.providers.map(item => [item.id, item.name])) },
        comparison: { candidates: perModel.flat() },
      };
    });
    pending.catch(() => { if (allPending === pending) allPending = null; });
    allPending = pending;
  }
  return allPending;
}

export function resetMarketCache() {
  catalogPending = null;
  allPending = null;
  offersByModel.clear();
}
