import { apiPost } from '../api/client.js';
import { investment, npv } from './v02-calculations.js';

const finite = Number.isFinite;

function decimal(value, scale) {
  const fixed = value.toFixed(scale);
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}

export async function simulateIrr(input, modelId, market = {}, signal) {
  const constraint = market.constraint || 'NONE';
  if (constraint !== 'NONE' && !market.filters) {
    throw new Error('시장 상한에 적용할 동일 비교 조건을 선택하세요.');
  }
  if (!modelId || Object.values(input).some(value => !Number.isFinite(value))) {
    throw new Error('GPU 모델과 모든 IRR 입력값을 입력하세요.');
  }
  if (!Number.isInteger(input.years) || input.years < 1 || input.years > 100
      || !Number.isSafeInteger(input.gpu) || input.gpu < 1 || input.gpu > 2147483647
      || input.initial <= 0 || input.opex < 0 || input.salvage < 0
      || input.util <= 0 || input.util > 1 || input.target <= -1 || input.price < 0) {
    throw new Error('투자금, 기간, GPU 수, 가동률과 가격의 입력 범위를 확인하세요.');
  }
  return apiPost('/api/v1/irr-simulations', {
    costInput: {
      modelId: String(modelId),
      items: [
        { itemType: 'ACQUISITION', status: 'USER_INPUT', amount: decimal(input.initial, 8),
          currency: 'USD', period: 'ONE_TIME' },
        { itemType: 'OPERATIONS', status: 'USER_INPUT', amount: decimal(input.opex, 8),
          currency: 'USD', period: 'YEAR' }
      ],
      assumptions: {
        gpuCount: input.gpu, depreciationYears: input.years, utilization: decimal(input.util, 8)
      }
    },
    analysisYears: input.years,
    residualValue: decimal(input.salvage, 8),
    targetIrr: decimal(input.target, 8),
    candidatePrices: [decimal(input.price, 12)],
    marketConstraint: constraint,
    ...(constraint === 'NONE' ? {} : { marketFilters: market.filters })
  }, { signal });
}

const marketFields = [
  'providerType', 'countryCode', 'regionCode', 'systemType', 'serviceOption', 'gpuCount',
  'contractType', 'commitmentMonths', 'contractProductType', 'intraNodeInterconnect', 'paymentOption'
];

export function marketChoices(groups) {
  const choices = new Map();
  for (const { groupKey } of groups) {
    const scope = Object.fromEntries(marketFields.filter(key => groupKey[key] != null)
      .map(key => [key, groupKey[key]]));
    if (marketFields.some(key => key !== 'commitmentMonths' && scope[key] == null)) continue;
    const value = JSON.stringify(scope);
    const plan = { ON_DEMAND: '온디맨드', SPOT: '스팟', COMMITMENT: '약정' }[scope.contractType];
    const label = [scope.regionCode, scope.providerType === 'GENERAL_CLOUD' ? '종합 클라우드' : 'GPU 전문 클라우드',
      plan, scope.commitmentMonths ? scope.commitmentMonths + '개월' : null,
      scope.gpuCount + ' GPU', scope.contractProductType, scope.paymentOption].filter(Boolean).join(' · ');
    choices.set(value, {value, label});
  }
  return [...choices.values()];
}

export function reviewRangeError(input){
 if(!finite(input.target)||input.target<0||input.target>2)return '가격 검토의 목표 IRR은 0~200%로 입력하세요.';
 if(input.salvage>input.initial)return '가격 검토에서는 잔존가치를 초기 투자금 이하로 입력하세요.';
 return null;
}
function validate(input){
 if(!input||Object.values(input).some(x=>x==null))throw Error('투자·가동률·IRR의 모든 입력을 채워 주세요. 0도 직접 입력하세요.');
 const rangeError=reviewRangeError(input);
 if(rangeError)throw Error(rangeError);
 const r=investment(input);
 if(![r.minimum,r.hours,...r.flows].every(finite))throw Error('입력이 계산 가능한 범위를 초과했습니다.');
 return r;
}
export function scenarios(input,rates,costAnnual=null){
 validate(input);
 if(!Array.isArray(rates)||rates.length!==3||rates.some(x=>!finite(x)||x<=0||x>1)||!(rates[0]<rates[1]&&rates[1]<rates[2]))throw Error('가동률은 0% 초과 100% 이하에서 보수 < 기준 < 낙관 순서로 입력하세요.');
 return rates.map((util,i)=>{
  const r=investment({...input,util}),revenue=input.price*r.hours;
  return {label:['보수','기준','낙관'][i],util,revenue,cash:revenue-input.opex,irr:r.irr,minimum:r.minimum,
   costUnit:finite(costAnnual)?costAnnual/r.hours:null,meets:npv(input.target,r.flows)>=-1e-7};
 });
}
export function comparison(candidate,record,now=Date.now()){
 const p=record?.normalized_price,t=Date.parse(record?.observed_at),reasons=['서버의 동일 조건 판정 미연결'];
 if(!finite(p)||p<=0)reasons.push('유효한 USD/GPU·시간 단가 없음');
 if(!Number.isFinite(t))reasons.push('수집 시각 미확인');
 else if(t>now)reasons.push('미래 수집 시각 · 확인 필요');
 if(record?.processing_status&&record.processing_status!=='success')reasons.push('최근 수집 상태 확인 필요');
 const valid=finite(candidate)&&candidate>=0&&finite(p)&&p>0;
 return {delta:valid?candidate-p:null,percent:valid?(candidate-p)/p*100:null,reasons,referenceOnly:true};
}
export function review(snapshot,upper){
 const {input}=snapshot,r=validate(input),costFloor=finite(snapshot.costAnnual)?snapshot.costAnnual/(8760*input.gpu*input.util):null;
 if(upper!=null&&(!finite(upper)||upper<=0))throw Error('사용자 가격 상한은 0보다 커야 합니다.');
 const lower=Math.max(r.minimum,costFloor??0),reasons=[];
 if(snapshot.costComplete!==true)reasons.push('원가 항목 완전성 미확인'+(snapshot.missing?.length?' · '+snapshot.missing.join(', '):''));
 if(upper==null)reasons.push('사용자 가격 상한 미입력');
 if(upper!=null&&lower>upper)reasons.push('필요 하한이 사용자 상한을 초과하여 가능한 구간 없음');
 if(input.price+1e-9<r.minimum)reasons.push('후보가격이 목표 IRR 필요가보다 낮음');
 if(costFloor!=null&&input.price+1e-9<costFloor)reasons.push('후보가격이 연간 환산 원가보다 낮음');
 if(upper!=null&&input.price>upper+1e-9)reasons.push('후보가격이 사용자 상한을 초과함');
 const interval=upper!=null&&lower<=upper?[lower,upper]:null;
 return {lower,upper,interval,costFloor,irrFloor:r.minimum,irr:r.irr,reasons,
  state:upper!=null&&lower>upper?'conflict':upper==null?'missing':snapshot.costComplete!==true?'conditional':'available',
  marketStatus:'실제 동일 조건 시장 상한·서버 추천가격·예측 정확도 검증 대기'};
}
