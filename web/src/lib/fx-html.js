// v-html 로 그리는 근거 창 안의 가격 (기존 fxPrice). fxState 를 읽으므로 computed 안에서 부르면 환율이 바뀔 때 다시 그려진다.
import { esc, isNumeric, money } from './format.js';
import { krwText } from './fx.js';
import { fxState } from '../stores/fx.js';

export function fxPriceHtml(usd) {
  if (!isNumeric(usd)) return '—';
  return `${money(usd)}<small class="v02-krw" data-usd="${Number(usd)}">${esc(krwText(usd, fxState.fx, fxState.manual))}</small>`;
}
