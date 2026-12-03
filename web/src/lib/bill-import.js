/* 개별 원가 계산기 · IDC 청구서로 채우기.
 * 청구서 엑셀을 cost-agent(/agent/v1/bills)에 올려 원가 항목으로 매핑하고, 담당자가 확인한 뒤 계산기 입력칸을 채운다.
 * 계산은 기존 '원가·후보가격 계산'(Spring)이 그대로 한다. 이 모듈은 숫자를 계산하지 않는다.
 */

const round = n => Math.round(Number(n) * 100) / 100;
const fmt = (n, currency) => currency === 'KRW' ? `${Math.round(n).toLocaleString('ko-KR')}원` : `$${Number(n).toLocaleString('en-US')}`;

export const AGENT_BASE = '/agent/v1';

// cost-agent(BE ItemType) → 계산기 행 id
const ROW_OF = {
  MEMORY: 'memory', NETWORK_STORAGE: 'network', RACK_FACILITY: 'rack', RENT: 'rent', OPERATIONS: 'ops',
  GPU: 'ops', OTHER: 'ops'
};
export const ITEM_LABEL = {
  ELECTRICITY: '전기료', RACK_FACILITY: '랙·전원·냉각 설비', RENT: '임차료', NETWORK_STORAGE: '네트워크·스토리지',
  OPERATIONS: '운영·유지보수', MEMORY: '별도 메모리', GPU: 'GPU 임차', ACQUISITION: '1회성 비용(취득비)', OTHER: '기타'
};

// ------------------------------------------------------------------ 오류 문구
// 업로드 한도 (cost-agent MAX_UPLOAD_MB·MAX_TOTAL_UPLOAD_MB, nginx·ingress 한도와 맞춘다)
export const UPLOAD_LIMITS = { fileMb: 5, totalMb: 20, files: 20 };
// 서버가 문구를 주지 못한 경우(프록시가 막은 413 등)에 보여 줄 문구. 상태 코드 숫자는 보여 주지 않는다.
const STATUS_MESSAGE = {
  400: '요청 내용을 확인해 주세요.',
  401: '로그인이 필요합니다. 다시 로그인해 주세요.',
  403: '권한이 없습니다.',
  404: '요청한 대상을 찾을 수 없어요. 처음부터 다시 시작해 주세요.',
  408: '응답이 늦어요. 잠시 후 다시 시도해 주세요.',
  409: '아직 준비되지 않았어요. 남은 단계를 마친 뒤 다시 시도해 주세요.',
  413: `파일이 너무 커요. 파일 하나는 ${UPLOAD_LIMITS.fileMb}MB, 합쳐서 ${UPLOAD_LIMITS.totalMb}MB까지 올릴 수 있어요. 나눠서 올려 주세요.`,
  415: 'xlsx, csv, pdf 파일만 올릴 수 있어요.',
  422: '입력값을 확인해 주세요.',
  429: '요청이 많아요. 잠시 후 다시 시도해 주세요.',
  500: '일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
  502: '원가 에이전트 서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.',
  503: '원가 에이전트 서버가 잠시 사용할 수 없어요. 잠시 후 다시 시도해 주세요.',
  504: '응답이 늦어요. 잠시 후 다시 시도해 주세요.'
};
export const NETWORK_MESSAGE = '서버에 연결할 수 없어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.';

/** 오류 응답 → 사용자 문구. 서버(BE·cost-agent)가 준 message를 우선 쓰고, 없으면 상태별 문구. */
export function errorMessage(status, data) {
  const detail = data?.detail;
  const fromServer = data?.message || (typeof detail === 'string' ? detail : detail?.message);
  if (fromServer && !(status >= 502 && status <= 504)) return fromServer;
  return STATUS_MESSAGE[status] || (status >= 500 ? STATUS_MESSAGE[500] : STATUS_MESSAGE[400]);
}

/** fetch + 오류 문구. 네트워크가 끊겨도 사용자 문구로. */
export async function requestJson(fetchImpl, url, init) {
  let response;
  try { response = await fetchImpl(url, init); } catch { throw new Error(NETWORK_MESSAGE); }
  let data = null;
  try { data = await response.json(); } catch { /* 비 JSON (프록시 오류 페이지 등) */ }
  if (!response.ok) throw new Error(errorMessage(response.status, data));
  return data;
}

async function readJson(response) {
  let data = null;
  try { data = await response.json(); } catch { /* 비 JSON */ }
  if (!response.ok) throw new Error(errorMessage(response.status, data));
  return data;
}

export async function uploadBill(file, fetchImpl = fetch) {
  const body = new FormData();
  body.append('file', file, file.name);
  return readJson(await fetchImpl(`${AGENT_BASE}/bills`, { method: 'POST', body }));
}

export async function correctBill(id, corrections, fetchImpl = fetch) {
  return readJson(await fetchImpl(`${AGENT_BASE}/bills/${encodeURIComponent(id)}/lines`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ corrections, save_template: true })
  }));
}

/** 매핑 결과(cost_items) → 계산기 입력값. 서버·GPU 취득비는 청구서에 없으므로 건드리지 않는다. */
export function toCostForm(draft) {
  const rows = {};
  const notes = [];
  let electricity = null;
  const add = (rowId, amount, currency, from) => {
    const row = rows[rowId];
    if (row && row.state === 'user') {
      if (row.currency !== currency) throw new Error(`${ITEM_LABEL[from]}: 통화가 섞여 있어 자동으로 합칠 수 없습니다.`);
      row.amount = round(row.amount + amount);
      row.types.push(from);
    } else {
      rows[rowId] = { state: 'user', amount: round(amount), currency, period: 'year', types: [from] };
    }
  };
  for (const item of draft.cost_items || []) {
    const type = item.item_type;
    if (item.status === 'INCLUDED_IN_OTHER') {
      const owner = ROW_OF[item.included_in];
      if (type === 'ELECTRICITY') electricity = owner ? { mode: 'included', includedIn: owner } : electricity;
      else if (ROW_OF[type] && owner && ROW_OF[type] !== owner && !rows[ROW_OF[type]]) {
        rows[ROW_OF[type]] = { state: 'included', includedIn: owner };
      }
      continue;
    }
    if (item.amount == null) continue;
    if (type === 'ELECTRICITY') {
      electricity = { mode: 'amount', amount: round(item.amount), currency: item.currency };
    } else if (type === 'ACQUISITION') {
      notes.push(`청구서의 1회성 비용 ${fmt(item.amount, item.currency)}은 자동으로 넣지 않았습니다. 서버·GPU 취득비에 포함할지 판단하세요.`);
    } else if (ROW_OF[type]) {
      if (type === 'GPU' || type === 'OTHER') notes.push(`${ITEM_LABEL[type]} ${fmt(item.amount, item.currency)}을 운영·유지보수에 더했습니다.`);
      add(ROW_OF[type], item.amount, item.currency, type);
    }
  }
  if (Object.keys(rows).length || electricity) notes.unshift('월 청구 금액은 12배 해서 연 운영비로 넣었습니다.');
  return { rows, electricity, notes };
}

// 청구서에 없는 큰 비용 → 계산기 행
const MISSING_ROWS = { OPERATIONS: ['ops'], NETWORK_STORAGE: ['network'], RACK_FACILITY: ['rack', 'rent'], RENT: ['rack', 'rent'], ELECTRICITY: ['electric'] };
const ROW_LABEL = { server: '서버·GPU 취득비', memory: '별도 메모리', network: '네트워크·스토리지', rack: '랙·전원·냉각 설비', rent: '임차료', ops: '운영·유지보수', electric: '전기료' };
// 계산에 꼭 필요한 입력 (id, 이름)
export const REQUIRED_FIELDS = [
  ['v02CostModel', 'GPU 모델'], ['v02Gpu', 'GPU 수'], ['v02Util', '유료 가동률'], ['v02Margin', '목표 마진']
];

/**
 * 빠진 값 목록. values = { rows: {id: {state, amount}}, fields: {id: value}, electricMode, anyKrw }
 * 반환: [{ key, label, reason }]  key는 'row:ops' / 'field:v02Gpu' / 'electric'
 */
export function findMissing(draft, values) {
  const out = [];
  const seen = new Set();
  const push = (key, label, reason) => { if (!seen.has(key)) { seen.add(key); out.push({ key, label, reason }); } };
  const onlyOther = r => r.autoTypes?.length && r.autoTypes.every(t => t === 'OTHER' || t === 'GPU') && String(r.amount) === String(r.autoAmount);
  const rowEmpty = id => { const r = values.rows[id]; return !r || r.state === 'missing' || ((r.state === 'user' || r.state === 'public') && (r.amount == null || r.amount === '' || onlyOther(r))); };
  const server = values.rows.server;
  if (!server || !['user', 'public'].includes(server.state) || server.amount == null || server.amount === '') {
    push('row:server', ROW_LABEL.server, '청구서에 없는 값 · 직접 입력');
  }
  for (const type of draft?.missing_items || []) {
    const targets = MISSING_ROWS[type] || [];
    if (targets.includes('electric')) {
      if (!values.electricMode || values.electricMode === 'missing') push('electric', ROW_LABEL.electric, '청구서에 없음 · 별도 계산 또는 금액 입력');
      continue;
    }
    // 공간처럼 두 행 중 하나만 있으면 되는 경우: 둘 다 비었을 때만 표시
    if (targets.every(rowEmpty)) targets.forEach(id => push('row:' + id, ROW_LABEL[id],
      onlyOther(values.rows[id] || {}) ? '청구서에 없음 · 지금 금액은 기타 항목만 · 실제 금액 확인' : '청구서에 없음 · 금액 입력 또는 다른 항목에 포함 선택'));
  }
  for (const [id, label] of REQUIRED_FIELDS) {
    const v = values.fields[id];
    if (v == null || v === '') push('field:' + id, label, '필수 입력');
  }
  if (values.anyKrw && (values.fields.v02CostFx == null || values.fields.v02CostFx === '')) push('field:v02CostFx', '비용 환산용 환율', '원화 비용이 있어 필수');
  return out;
}
