// 계약 할인·견적 입력값과, 원가·제안가 화면에서 넘겨받은 판매단가 (기존 contract-quote-launcher.js GpuContractQuote).
import { reactive } from 'vue';

const sourceKey = 'gpu-contract-cost-source-v1';
const valid = r => r && [r.price, r.cost].every(v => (typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '' && Number.isFinite(Number(v))) && Number(r.price) > 0 && Number(r.cost) >= 0;

export const quoteDefaults = () => ({ model: '', currency: 'USD', price: '', cost: '', quantity: '1', billing: 'full', monthlyHours: '', discount3: '', discount5: '', sourceLabel: '사용자 직접 입력' });

function restore() {
  try {
    const value = JSON.parse(sessionStorage.getItem(sourceKey));
    if (valid(value) && typeof value.id === 'string' && typeof value.time === 'string') return value;
  } catch { /* 저장소를 쓸 수 없어도 화면 계산은 이어 간다 */ }
  return null;
}

export const quote = reactive({ source: restore(), draft: quoteDefaults(), result: null, sourceId: null, models: null, autoImport: false });

export function invalidateCost() {
  quote.source = null;
  try { sessionStorage.removeItem(sourceKey); } catch { /* 메모리 상태는 초기화됨 */ }
}
/** 원가·제안가 계산 결과를 견적 화면으로 넘긴다 */
export function acceptCost(result) {
  const values = { price: result?.candidatePrice, cost: result?.hourlyCost };
  if (!valid(values)) { invalidateCost(); return; }
  quote.source = { id: crypto.randomUUID(), price: Number(values.price), cost: Number(values.cost), time: new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) };
  try { sessionStorage.setItem(sourceKey, JSON.stringify(quote.source)); } catch { /* 현재 탭에서는 사용 가능 */ }
}
export function openFromCost(router) {
  quote.autoImport = true;
  router.push('/discounts');
}

/** '요금제별 가격 조회' 필터 (기존 erd-preview.js contractFilters / contractProductId / contractChoices) */
export const contractView = reactive({ filters: { modelId: 'ALL', providerId: 'ALL', type: 'ALL', term: 'ALL' }, productId: '', choices: {} });
