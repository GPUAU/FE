import { docLabel, parseHint, usd, money, KIND_LABEL, stepLevel } from './invoice.js';

export const CELL_LABEL = {
  rack: '랙·상면 사용료', rent: '공간 임대료', electricity: '전력·냉각', network: '회선·스토리지',
  operations: '운영비 (청구서 운영비 + 사내 인건비·판관비)', gpu_lease: 'GPU 임차', memory: '메모리', other: '기타',
  acquisition: '서버·GPU 취득비', gpu_model: 'GPU 모델', gpu_count: 'GPU 수', depreciation_years: '감가상각 연수',
  utilization: '유료 가동률', pricing_method: '마진 방식', target_rate: '목표 마진', fx_krw_per_usd: '환율 (원/달러)',
  discount_3: '3년 약정 할인', discount_5: '5년 약정 할인',
  plan_annual_cost: '검산 연간 원가', plan_hourly_cost: '검산 시간당 원가', plan_price: '검산 시간당 판매가', plan_price_usd: '검산 달러 판매가'
};
const CORE_CELLS = ['rack', 'electricity', 'network', 'operations', 'acquisition'];
export const CELL_STATUS = { filled: '채움', included: '다른 요금에 포함', excluded: '제외', empty: '빈칸', conflict: '충돌' };
const METHOD_LABEL = { REVENUE_MARGIN: '매출 기준 이익률', COST_MARKUP: '원가 가산율' };

export function cellValue(cell) {
  if (cell.value == null || cell.value === '') return '—';
  if (cell.unit === '%') return `${Math.round(Number(cell.value) * 1000) / 10}%`;
  if (cell.unit === '원' || cell.currency === 'KRW') return money(cell.value, 'KRW');
  if (cell.unit === 'method') return METHOD_LABEL[cell.value] || cell.value;
  if (typeof cell.value === 'number') return `${cell.value.toLocaleString('ko-KR')}${cell.unit === 'KRW/USD' ? '원/달러' : cell.unit || ''}`;
  return String(cell.value);
}
const ASSUMPTION_CELL = { gpu_count: 'gpu_count', depreciation_years: 'depreciation_years', utilization: 'utilization',
  target_rate: 'target_rate', pricing_method: 'pricing_method', fx_krw_per_usd: 'fx_krw_per_usd', acquisition: 'acquisition_amount', gpu_model: 'model_name' };

/** 담당자가 가정값 확인에서 문서 값과 다르게 정한 칸: { 칸 키: { from(문서 셀), to(새 값을 넣은 셀) } }. */
export function sheetOverrides(s) {
  const a = s?.assumptions, cells = s?.sheet?.cells;
  if (!a?.confirmed || !cells) return {};
  const out = {};
  for (const [key, ak] of Object.entries(ASSUMPTION_CELL)) {
    const c = cells[key], v = a[ak];
    if (!c || v == null || v === '' || c.status === 'conflict') continue;
    let changed;
    if (key === 'gpu_model') changed = c.value != null && !String(c.value).toUpperCase().startsWith(String(v).toUpperCase());
    else if (key === 'pricing_method') changed = String(c.value ?? '') !== String(v);
    else changed = c.value == null || c.value === '' || Math.abs(Number(c.value) - Number(v)) > 1e-9 * Math.max(1, Math.abs(Number(v)));
    if (key === 'acquisition' && (a.acquisition_currency || 'KRW') !== (c.currency || 'KRW')) changed = true;
    if (!changed) continue;
    const to = { ...c, value: key === 'gpu_model' ? String(v) : (key === 'pricing_method' ? v : Number(v)), status: 'filled' };
    if (key === 'acquisition') { to.currency = a.acquisition_currency || 'KRW'; to.unit = to.currency === 'KRW' ? '원' : ''; }
    out[key] = { from: c, to };
  }
  return out;
}

export function sheetRows(session) {
  const changes = sheetOverrides(session);
  return Object.values(session.sheet?.cells || {})
    .filter(cell => cell.status !== 'empty' || CORE_CELLS.includes(cell.key) || changes[cell.key])
    .map(cell => {
      const change = changes[cell.key];
      const original = cell.value == null || cell.value === '' ? '빈칸' : cellValue(cell);
      const fixed = change && (change.to.currency && change.to.currency !== 'KRW' && change.to.unit !== '원'
        ? money(change.to.value, change.to.currency) : cellValue(change.to));
      return { cell, label: CELL_LABEL[cell.key] || cell.key, original, change, fixed,
        documents: [...new Set((cell.sources || []).map(source => source.doc))] };
    });
}
export function summaryTone(line, s) {
  const t = String(line || '');
  const cost = Number(s?.simulation?.hourlyCost);
  const term = t.match(/^(\d+)년 계약가 \$([\d.]+)/);
  if (term) return Number.isFinite(cost) && Number(term[2]) < cost ? 'bad' : '';
  const check = t.match(/자동 검증 (\d+)\/(\d+)/);
  if (check) return Number(check[1]) < Number(check[2]) ? 'bad' : '';
  if (/승인 검토 판정: 재검토|불완전 원가|손실/.test(t)) return 'bad';
  if (/승인 검토 판정: 조건부|불일치|빠져 있습니다|예시값/.test(t)) return 'warn';
  const m = s?.market, cand = Number(s?.simulation?.candidatePrice);
  if (/^시장 공개가격/.test(t) && m?.count && Number.isFinite(cand) && (cand < m.min || cand > m.max)) return 'warn';
  return '';
}

/** 담당자가 고른 진행 사유만 보인다 (조건부 항목에 자동으로 붙는 '참고 확인'은 숨김). */
export const shownReason = f => Boolean(f?.reason) && f.reason !== '참고 확인';

/** 승인 판정 한 덩어리: 제안가와 같은 줄 오른쪽에 둔다. */
export function verdictOf(s) {
  const ap = s.approval;
  if (!ap) return null;
  const fs = ap.findings?.length ? ap.findings
    : (ap.reasons || []).map(message => ({ level: ap.verdict === '재검토' ? '재검토' : '조건부', message }));
  const count = lv => fs.filter(f => f.level === lv).length;
  const tally = [['재검토', count('재검토')], ['조건부', count('조건부')]].filter(([, n]) => n).map(([lv, n]) => `${lv} ${n}`).join(' · ');
  const tone = ap.verdict === '재검토' ? 'high' : ap.verdict === '조건부' ? 'mid' : 'ok';  // CSS 선택자에는 한글을 쓰지 않는다 (인코딩)
  const note = ap.verdict === '재검토' ? "재검토 사유는 사유를 적어도 판정이 바뀌지 않아요. 가정값이나 할인율을 고쳐 다시 계산해야 '승인 권고'가 됩니다."
    : ap.verdict === '조건부' ? '조건부 사유는 승인 보고서에 사유와 함께 남습니다.' : '';
  return { ap, fs, tally, tone, note };
}

export function humanActions(session, key) {
  const actions = (session.events || []).filter(event => event.step === key && event.kind === 'answer' && event.message)
    .map(event => ({ kind: 'answer', text: event.message }));
  if (key === 'ASSUMPTIONS') {
    for (const row of sheetRows(session).filter(row => row.change)) {
      actions.push({ kind: 'edit', label: row.label, original: row.original, fixed: row.fixed });
    }
  }
  if (key === 'MISSING') {
    Object.keys(session.sheet_answers || {}).forEach(cell => {
      if (session.sheet?.cells?.[cell] || CELL_LABEL[cell]) actions.push({ kind: 'confirm', text: `${CELL_LABEL[cell] || cell} 확인` });
    });
  }
  if (key === 'REVIEW') {
    for (const finding of (session.approval?.findings || []).filter(shownReason)) {
      actions.push({ kind: 'reason', text: `${finding.message} — 진행 사유: ${finding.reason}` });
    }
  }
  return actions;
}

export function reviewSteps(session) {
  return (session.board || []).filter(step => step.status !== 'PENDING').map(step => {
    const agent = (step.key === 'REVIEW' ? [] : (step.details || []).filter(Boolean))
      .map(text => ({ label: '근거', text }));
    for (const event of session.events || []) {
      if (event.step === step.key && event.kind !== 'answer' && event.message) {
        agent.push({ label: KIND_LABEL[event.kind] || event.kind, text: event.message, warn: event.kind === 'warn' });
      }
    }
    const people = humanActions(session, step.key);
    const edits = people.filter(person => person.kind === 'edit').length;
    return { step, level: stepLevel(step, session) || '', agent, people, edits };
  });
}
export const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** 화면에 찍는 달러는 센트 단위로 먼저 반올림한다. 차이는 반올림한 값끼리 빼서, 찍힌 숫자끼리 항상 맞게 한다. */
const cents = v => (v == null ? null : Math.round(v * 100) / 100);
const wonOf = (v, fx) => (v == null || !fx ? null : Math.round(v * fx));
export const won = n => (n == null ? '' : `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('ko-KR')}원`);
export const signedUsd = d => (d == null ? '—' : `${d < 0 ? '−' : '+'}${usd(Math.abs(d))}`);
export const signedWon = d => (d == null ? '' : `${d < 0 ? '−' : '+'}${Math.abs(d).toLocaleString('ko-KR')}원`);

/** 제안가가 시장 공개가격 범위의 어디쯤인지 한 문장 (범위 밖이면 몇 % 벗어났는지). */
export function marketGap(m, price) {
  if (!m?.count || m.min == null || price == null) return null;
  if (price < m.min) {
    const p = Math.round((1 - price / m.min) * 100);
    return { tone: 'warn', text: `시장 최저가 ${usd(m.min)}보다 ${p}% 낮음`, value: `−${p}%`, note: `최저가 ${usd(m.min)}보다 낮음` };
  }
  if (price > m.max) {
    const p = Math.round((price / m.max - 1) * 100);
    return { tone: 'warn', text: `시장 최고가 ${usd(m.max)}보다 ${p}% 높음`, value: `+${p}%`, note: `최고가 ${usd(m.max)}보다 높음` };
  }
  return { tone: '', text: `시장 범위 안 (중앙값 ${usd(m.median)})`, value: '범위 안', note: `중앙값 ${usd(m.median)}` };
}

/** 가격 표의 숫자: 화면 반올림 기준 달러와 원화. 원가·마진·제안가와 기간별 가격이 서로 맞게 한 번에 계산한다. */
export function priceFigures(s) {
  const r = s.simulation || {};
  const a = s.assumptions || {};
  const fx = num(a.fx_krw_per_usd);
  const cost = num(r.hourlyCost), price = num(r.candidatePrice);
  const costC = cents(cost), priceC = cents(price);
  const costW = wonOf(cost, fx), priceW = wonOf(price, fx);
  const rows = [{ label: '온디맨드 (제안가)', discount: null, price }, ...(s.terms || []).map(t => ({ label: `${t.years}년 계약가`, discount: t.discount_rate, price: num(t.price) }))]
    .map(t => {
      const pc = cents(t.price), pw = wonOf(t.price, fx);
      return { ...t, usd: pc, won: pw, diff: costC != null && pc != null ? cents(pc - costC) : null, diffWon: costW != null && pw != null ? pw - costW : null };
    });
  return {
    fx, cost: costC, price: priceC, costWon: costW, priceWon: priceW,
    margin: costC != null && priceC != null ? cents(priceC - costC) : null,
    marginWon: costW != null && priceW != null ? priceW - costW : null,
    marginRate: cost != null && price > 0 ? Math.round(((price - cost) / price) * 100) : null,
    rows
  };
}
export function fxBasis(a) {
  const fx = num(a?.fx_krw_per_usd);
  if (!fx) return null;
  const h = parseHint(a?.sources?.fx_krw_per_usd || '');
  const doc = h.docs.length ? docLabel(h.docs[0]) : null;
  const ext = h.notes.map(n => {
    const m = n.match(/^(.*?)\s+([\d,.]+)과\s*([+−-][\d.]+%)$/);  // '한국수출입은행 2026-11-23 1,337과 +3.2%'
    return m ? `${m[1]} 고시 ${m[2]}원 대비 ${m[3]}` : n;
  });
  return { value: `${fx.toLocaleString('ko-KR')}원/달러`, source: doc ? `${doc.short} ${doc.title}` : (h.grade || ''), ext: ext.join(' · ') };
}

/** 제안가 아래 수식: 마진 방식에 맞는 제안가 식과 시간당 원가 식. 반올림 차이가 생기지 않게 숫자 대신 기준값만 넣는다. */
export function priceFormula(s) {
  const a = s.assumptions || {};
  const r = s.simulation || {};
  const rate = num(a.target_rate);
  const util = num(a.utilization) ?? num(r.appliedAssumptions?.utilization);
  const gpus = a.gpu_count ?? r.appliedAssumptions?.gpuCount;
  const markup = a.pricing_method === 'COST_MARKUP';
  const pct = v => `${Math.round(v * 1000) / 10}%`;
  return [
    rate != null ? (markup ? `제안가 = 시간당 원가 × (1 + 원가 가산율 ${pct(rate)})` : `제안가 = 시간당 원가 ÷ (1 − 목표 이익률 ${pct(rate)})`) : '',
    `시간당 원가 = 연간 원가 ÷ (${gpus ? `GPU ${gpus}장` : 'GPU 수'} × 8,760시간 × ${util != null ? `가동률 ${pct(util)}` : '가동률'})`,
    '연간 원가 = 감가상각비 + 시설비 + 운영비'
  ].filter(Boolean);
}
