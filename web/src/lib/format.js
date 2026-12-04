// 화면 공통 표시 형식. 기존 market-erd.js · comparison-v02.js · signature.js · app.js 의 도우미를 옮겼다.

export const isNumeric = value => value != null && String(value).trim() !== '' && Number.isFinite(Number(value));

/** USD 가격: $1,234.56 (값이 없으면 —) */
export const money = value => value == null ? '—' : '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** KST 날짜 YYYY-MM-DD (없으면 빈 문자열) */
export function kstDay(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** KST 날짜, 값이 없으면 '미확인' */
export const day = value => value ? kstDay(value) : '미확인';

/** KST 날짜·시각 + ' KST' */
export const kstTime = value => value ? new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' KST' : '미확인';

export const termLabels = { on_demand: '온디맨드', spot: '스팟', commitment: '장기약정' };
export const comparisonModes = { strict: '동일 조건', region_excluded: '지역 제외', reference: '참고 비교' };

/** 비어 있거나 unknown 이면 '미확인' */
export const valueOrUnknown = value => value == null || value === '' || value === 'unknown' ? '미확인' : String(value);

/** '리전 / 국가'. 둘 다 없으면 '미확인' 하나만, 하나만 없으면 그쪽만 '미확인' (null / null 표시 방지) */
export const regionCountryLabel = (region, country) => {
  const [r, c] = [valueOrUnknown(region), valueOrUnknown(country)];
  return r === '미확인' && c === '미확인' ? '미확인' : `${r} / ${c}`;
};

export function countryLabel(code) {
  try {
    const name = new Intl.DisplayNames(['ko'], { type: 'region' }).of(code);
    return name === code ? code : `${name} (${code})`;
  } catch {
    return code;
  }
}

export const marketCertainty = { EXACT: '확정가', FROM: '시작가', RANGE: '범위가', SCENARIO: '시나리오', UNKNOWN: '가격 구분 미확인' };
export const marketDisclosure = { PUBLIC: '공개가', NOT_DISCLOSED: '가격 미공개', LOGIN_REQUIRED: '로그인 필요', CONTACT_SALES: '영업 문의', QUOTE_REQUIRED: '견적 문의', UNKNOWN: '공개 여부 미확인' };
export const marketPayment = { ALL_UPFRONT: '전액 선납', PARTIAL_UPFRONT: '일부 선납', NO_UPFRONT: '선납 없음', NOT_APPLICABLE: '해당 없음', UNKNOWN: '미확인' };
export const marketExclusions = {
  notFoundOffers: '최근 확인에서 공개가 미확보',
  nonExactOffers: '확정 단가 아님',
  incomparableOffers: '동일 조건 판단에 필요한 정보 누락',
  missingPriceOffers: '관측 가격 미확보',
  unavailableNormalizationOffers: '실효 단가 환산 불가',
};

/** 가격 정렬: 값이 없는 행은 항상 뒤로 */
export function priceOrder(a, b, descending = false) {
  if (!isNumeric(a)) return isNumeric(b) ? 1 : 0;
  if (!isNumeric(b)) return -1;
  return (Number(a) - Number(b)) * (descending ? -1 : 1);
}

export function catalogModelListUrl(model, params = new URLSearchParams()) {
  const query = params.toString();
  return '#/catalog/models/' + encodeURIComponent(model) + (query ? '?' + query : '');
}

/** 엑셀에서 수식으로 해석되지 않게 막은 CSV 다운로드 */
export function csvText(header, rows) {
  const cell = value => {
    let text = value == null ? '' : String(value);
    const formula = /^[=+@-]/.test(text.trimStart().normalize('NFKC'));
    const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text);
    if (/^[\t\r\n]/.test(text) || (formula && !numeric)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  return '﻿' + [header, ...rows].map(row => row.map(cell).join(',')).join('\n');
}

export function downloadCSV(name, header, rows) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csvText(header, rows)], { type: 'text/csv;charset=utf-8' }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 500);
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** HTML 문자열을 만들 때 쓰는 이스케이프 (기존 esc/mh) */
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** 비었으면 '미확인' (기존 market-erd.js mv) */
export const escOrUnknown = value => value == null || value === '' ? '미확인' : esc(value);
export const marketFreshness = { CURRENT: '관측 시각 확인', STALE: '관측 시각 확인', UNKNOWN: '확인 시각 미확인' };
export const contractPriceKind = { EXACT: '확정가', SCENARIO: '시나리오', FROM: '시작가', RANGE: '가격 범위', UNKNOWN: '가격 구분 미확인' };
export const marketFieldLabels = {
  providerType: '사업자 유형', countryCode: '국가', regionCode: '리전', systemType: '시스템',
  serviceOption: '서비스', gpuCount: 'GPU 수', contractType: '계약', contractProductType: '계약 상품',
  commitmentMonths: '약정 개월', paymentOption: '지불 방식', minimumQuantity: '최소 물량',
  minimumQuantityUnit: '최소 물량 단위', intraNodeInterconnect: '노드 내 연결', vcpuCount: 'vCPU',
  ramGb: 'RAM(GB)', vramGbPerGpu: 'GPU당 VRAM(GB)', specScope: '구성 범위',
  storageDescription: '스토리지', interNodeNetwork: '노드 간 네트워크',
};
export const safeLink = (url, label) => /^https?:\/\//.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>` : '미확인';
