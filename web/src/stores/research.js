// 사업자 비교·가격 이력 화면에서 고른 조건 (기존 research-workspace.js RW.pair / RW.history).
import { reactive } from 'vue';
import { defaultChipModel } from '../lib/providers.js';

export const pairState = reactive({ model: defaultChipModel, term: 'on_demand', group: 'general', providers: ['AWS', 'Oracle'], regions: ['ALL', 'ALL'], picks: ['', ''], diffOnly: false });
export const historyState = reactive({ model: defaultChipModel, term: 'ON_DEMAND', provider: 'ALL', region: 'ALL', offer: 'ALL', q: '', page: 0 });

/** 화면을 떠날 때 모델을 기본값으로 되돌린다 (기존 researchRoute) */
export function leavePair() {
  if (pairState.model !== defaultChipModel) Object.assign(pairState, { model: defaultChipModel, regions: ['ALL', 'ALL'], picks: ['', ''] });
}
export function leaveHistory() {
  if (historyState.model !== defaultChipModel) Object.assign(historyState, { model: defaultChipModel, provider: 'ALL', region: 'ALL', offer: 'ALL', page: 0 });
}
