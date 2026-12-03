// 견적 화면의 경쟁사 약정 비교 계산 (기존 contract-quote-market.mjs 중 순수 함수). 표 그리기는 components/discounts/QuoteMarket.vue.
import {fetchContractCatalog} from './spring-contracts.js';
export const pay = {ALL_UPFRONT:'전액 선납',PARTIAL_UPFRONT:'일부 선납',NO_UPFRONT:'선납 없음',NOT_APPLICABLE:'해당 없음'};
const reasons = {BASE_PRICE_MISSING:'유효한 온디맨드 기준가 없음',AMBIGUOUS_BASE_PRICE:'온디맨드 기준가 미확정',COMMITMENT_PRICE_STALE:'약정 가격 조건 확인 필요',COMMITMENT_PRICE_NOT_AVAILABLE:'최근 약정 가격 미확보',COMMITMENT_PRICE_NOT_EXACT:'확정가 조건 미충족',COMMITMENT_PRICE_MISSING:'약정 환산 단가 없음',CONDITIONS_NOT_COMPARABLE:'비교 조건 미충족',PRICE_NOT_OBSERVED:'관측 가격 없음',LATEST_PRICE_NOT_AVAILABLE:'최근 가격 미확보'};
export const kind = {EXACT:'확정가',SCENARIO:'시나리오 단가',FROM:'시작가',RANGE:'범위 가격',UNKNOWN:'가격 구분 미확인'};
export const freshness = {CURRENT:'관측 시각 확인',STALE:'관측 시각 확인',UNKNOWN:'확인 시각 미확인'};
const amount = offer => {
  const value=offer?.effective?.amount;
  return offer?.effective?.status==='OK' && value!=null && String(value).trim()!=='' && Number.isFinite(Number(value)) && Number(value)>=0 ? Number(value) : null;
};
export const price = value => value==null?'데이터 없음':Number(value).toLocaleString('ko-KR',{maximumFractionDigits:6});
const normalize = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();

// Match whole model names; B200 must never select GB200, nor B300 select GB300.
export function matchQuoteModel(text, models) {
  const input=' '+normalize(text)+' ';
  const matches=models.filter(model=>input.includes(' '+normalize(model.name)+' '));
  const specific=matches.filter(model=>!matches.some(other=>other!==model && (' '+normalize(other.name)+' ').includes(' '+normalize(model.name)+' ')));
  return specific.length===1?specific[0]:null;
}

export function quoteMarketRows(product, comparison) {
  const items=comparison.items;
  const onDemand=items.filter(offer=>offer.contractType==='ON_DEMAND');
  return [36,60].flatMap(months=>{
    const offers=items.filter(offer=>offer.contractType==='COMMITMENT' && Number(offer.months)===months);
    return (offers.length?offers:[null]).map(offer=>{
      const approvedBase=offer?.discount?.baseOfferId==null?null:onDemand.find(base=>base.offerId===offer.discount.baseOfferId);
      const baseline=approvedBase || (onDemand.length===1?onDemand[0]:null);
      const baselineAmount=amount(baseline), offerAmount=amount(offer);
      const value=offer?.discount?.discountRate;
      const rate=offer?.discount?.status==='OK' && approvedBase && amount(approvedBase)>0 && offerAmount!=null && value!=null && String(value).trim()!=='' && Number.isFinite(Number(value))?Number(value):null;
      return {product,months,offer,baseline,baselineAmount,amount:offerAmount,rate,
        reason:!offer?'해당 기간의 수집 데이터 없음':reasons[offer.discount?.reason] || (baselineAmount==null?'온디맨드 기준가 없음':'비교 조건 미확인')};
    });
  });
}

const catalogs=new WeakMap();
/** 1분 동안 같은 계약 카탈로그를 다시 쓴다 */
export function catalogFor(request) {
  const cached=catalogs.get(request);
  if(cached && Date.now()-cached.time<60000)return cached.promise;
  const promise=fetchContractCatalog(request,{includeOnDemandOnly:true});
  catalogs.set(request,{time:Date.now(),promise});
  promise.catch(()=>{if(catalogs.get(request)?.promise===promise)catalogs.delete(request);});
  return promise;
}
export const marketDate = offer => {const time=Date.parse(offer?.collectedAt);return Number.isFinite(time)?new Date(time).toISOString().slice(0,16).replace('T',' ')+' UTC':'수집 시각 미확인';};
