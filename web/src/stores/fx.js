import { reactive } from 'vue';
import { fetchLatestFx } from '../lib/fx.js';

// 화면 전체가 같은 환율을 쓴다. 사용자 환율은 메모리에만 두고 저장하지 않는다.
export const fxState = reactive({ fx: null, manual: null, loading: false });

let pending = null;
export function loadFx(force = false) {
  if (pending) return pending;
  if (!force && fxState.fx) return Promise.resolve(fxState.fx);
  fxState.loading = true;
  pending = fetchLatestFx()
    .then(data => { fxState.fx = data; return data; })
    .finally(() => { fxState.loading = false; pending = null; });
  return pending;
}

export function setManualFx(value) { fxState.manual = value; }
