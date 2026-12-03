import { AGENT_BASE, requestJson, UPLOAD_LIMITS, errorMessage, NETWORK_MESSAGE } from './bill-import.js';

export const STEP_ORDER = ['ANALYZE', 'MISSING', 'ASSUMPTIONS', 'SIMULATE', 'MARKET', 'TERMS', 'REVIEW', 'REPORT'];
export const STATUS_LABEL = { PENDING: '대기', RUNNING: '진행 중', WAITING: '확인 필요', DONE: '완료', WARNING: '완료 · 확인 사항', ERROR: '중단' };
export const KIND_LABEL = { think: '판단', tool: '도구', ask: '질문', answer: '답변', result: '결과', warn: '주의' };
export const ITEM_LABEL = {
  ELECTRICITY: '전기료', RACK_FACILITY: '랙·상면', RENT: '임차료·공간', NETWORK_STORAGE: '네트워크·스토리지', OPERATIONS: '운영·유지보수',
  MEMORY: '메모리', GPU: 'GPU 임차', ACQUISITION: '취득비(1회)', OTHER: '기타'
};
export const MAPPER_LABEL = { llm: 'AI 분류', rules: '키워드 규칙', template: '저장된 양식' };

export const usd = n => n == null || n === '' || Number.isNaN(Number(n)) ? '—' : `$${Number(n).toFixed(2)}`;
export function money(amount, currency) {
  if (amount == null) return '—';
  const n = Number(amount);
  if (currency === 'KRW') {
    if (Math.abs(n) >= 1e8) return `${(n / 1e8).toFixed(2).replace(/\.?0+$/, '')}억 원`;
    if (Math.abs(n) >= 1e4) return `${Math.round(n / 1e4).toLocaleString('ko-KR')}만 원`;
    return `${Math.round(n).toLocaleString('ko-KR')}원`;
  }
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

// ------------------------------------------------------------------ API
function call(fetchImpl, path, init) {
  return requestJson(fetchImpl, `${AGENT_BASE}${path}`, init);  // 오류는 사용자 문구로 (bill-import.mjs errorMessage)
}

const ALLOWED = /\.(xlsx|csv|pdf)$/i;
/** 올리기 전에 확인: 파일 종류·개수·파일당 크기·합계. 문제가 없으면 null. */
export function checkUpload(files) {
  const MB = 1024 * 1024;
  const { fileMb, totalMb, files: maxFiles } = UPLOAD_LIMITS;
  if (files.length > maxFiles) return `한 번에 최대 ${maxFiles}개까지 올릴 수 있어요. 나눠서 올려 주세요.`;
  const bad = files.find(f => !ALLOWED.test(f.name || ''));
  if (bad) return `'${bad.name}': xlsx, csv, pdf 파일만 올릴 수 있어요.`;
  const big = files.find(f => f.size > fileMb * MB);
  if (big) return `'${big.name}' 파일이 너무 커요. 파일 하나는 최대 ${fileMb}MB까지 올릴 수 있어요.`;
  if (files.reduce((n, f) => n + f.size, 0) > totalMb * MB) return `올린 파일을 합쳐 최대 ${totalMb}MB까지 보낼 수 있어요. 나눠서 올려 주세요.`;
  return null;
}

/** 파일 하나(File)는 예전처럼 'file', 여러 개(배열)는 'files'로 보낸다 (부서별 문서 → 원가 기준표). */
function startForm(fileOrFiles, goal) {
  const body = new FormData();
  const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
  if (files.length === 1) body.append('file', files[0], files[0].name);
  else files.forEach(f => body.append('files', f, f.name));
  if (goal.modelId) body.append('model_id', goal.modelId);
  if (goal.gpuCount) body.append('gpu_count', String(goal.gpuCount));
  body.append('terms', (goal.terms || [3, 5]).join(','));
  return body;
}

export const JOB_POLL_MS = 1500;
const POLL_RETRIES = 3;  // 진행률 조회가 잠깐 끊겨도 바로 실패로 보지 않는다
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 백그라운드 작업 진행률 → 대기 문구 */
export function jobProgressText(job) {
  if (!job) return '처리하는 중';
  if (job.status === 'queued') return job.ahead ? `앞선 문서 읽기 ${job.ahead}건을 기다리는 중` : '곧 문서 읽기를 시작해요';
  if (job.status === 'analyzing') return '문서를 다 읽었어요. 항목을 분류하고 원가를 대조하는 중';
  if (job.status === 'reading') {
    const n = Math.min((job.done || 0) + 1, job.total || 1);
    const pages = job.pages > 1 ? ` (${job.page}/${job.pages}쪽)` : '';
    return `문서 읽는 중 ${n}/${job.total || 1}${job.current ? ` · ${job.current}` : ''}${pages}`;
  }
  return '처리하는 중';
}

/**
 * 세션 시작. 스캔 PDF OCR은 수 분 걸릴 수 있어 서버 백그라운드 작업(/agent/jobs)으로 맡기고 진행률을 받아 온다.
 * onProgress(job)로 진행 상황을 알리고, cancelled()가 참이면 기다리기를 멈춘다. 서버가 예전 버전이면(404·405) 기다리는 방식으로.
 */
export async function startSession(fileOrFiles, goal, fetchImpl = fetch, { onProgress, cancelled, wait = sleep } = {}) {
  let res;
  try { res = await fetchImpl(`${AGENT_BASE}/agent/jobs`, { method: 'POST', body: startForm(fileOrFiles, goal) }); }
  catch { throw new Error(NETWORK_MESSAGE); }
  if (res.status === 404 || res.status === 405) {
    return call(fetchImpl, '/agent/sessions', { method: 'POST', body: startForm(fileOrFiles, goal) });
  }
  let job = null;
  try { job = await res.json(); } catch { /* 비 JSON (프록시 오류 페이지 등) */ }
  if (!res.ok) throw new Error(errorMessage(res.status, job));
  if (!job?.jobId) return job;  // 작업이 아니라 세션을 바로 준 경우
  let misses = 0;
  for (;;) {
    if (job.status === 'done') { onProgress?.(job); return job.session; }
    if (job.status === 'error') throw new Error(job.error?.message || '문서를 읽지 못했어요. 다시 시도해 주세요.');
    onProgress?.(job);
    await wait(JOB_POLL_MS);
    if (cancelled?.()) { const e = new Error('취소됨'); e.name = 'AbortError'; throw e; }
    try { job = await call(fetchImpl, `/agent/jobs/${encodeURIComponent(job.jobId)}`); misses = 0; }
    catch (ex) {
      if (/찾을 수 없어요/.test(ex.message) || ++misses > POLL_RETRIES) throw ex;  // 작업이 사라졌으면(서버 재시작) 바로 알린다
    }
  }
}

export function sendAnswer(id, answer, fetchImpl = fetch) {
  return call(fetchImpl, `/agent/sessions/${encodeURIComponent(id)}/answer`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answer)
  });
}

export const reportUrl = id => `${AGENT_BASE}/agent/sessions/${encodeURIComponent(id)}/report.xlsx`;
export const reportHtmlUrl = id => `${AGENT_BASE}/agent/sessions/${encodeURIComponent(id)}/report.html`;
/** 승인 보고서를 열자마자 인쇄 창(PDF로 저장)을 띄운다. 보고서 HTML에 A4 인쇄 서식이 있다. */
export const reportPdfUrl = id => `${reportHtmlUrl(id)}?print=1`;

// ------------------------------------------------------------------ 진행률
export function progressOf(s) {
  const board = s?.board || [];
  const finished = s?.step === 'DONE';
  const total = board.length || STEP_ORDER.length;
  // 끝난 세션은 중단된 단계만 빼고 모두 마친 것으로 센다 (승인 검토가 '확인 대기'로 남아도 7/8로 보이지 않게)
  const done = finished ? board.filter(b => b.status !== 'ERROR').length
    : board.filter(b => b.status === 'DONE' || b.status === 'WARNING').length;
  const cur = board.find(b => b.key === s?.step) || board.find(b => ['WAITING', 'RUNNING', 'ERROR'].includes(b.status));
  return { done, total, pct: Math.round((done / total) * 100), current: cur || null, finished };
}

/** 단계 아래 한 줄 요약: 길면 첫 구절만 보이고 전체는 툴팁으로 둔다. */
export function shortSummary(text) {
  const s = String(text || '');
  if (s.length <= 24) return s;
  return s.split(' · ')[0];
}

const LEVEL_OF = { 재검토: 'high', 조건부: 'mid' };
const LEVEL_RANK = { note: 1, mid: 2, high: 3 };
export const FLAG_LABEL = { high: '재검토 필요', mid: '확인 필요', note: '참고' };
export const levelOfFinding = f => LEVEL_OF[f?.level] || 'mid';

/** 이 단계와 이어진 승인 검토 발견 사항. 승인 검토 단계는 전부. */
export function stepFindings(s, key) {
  const fs = s?.approval?.findings || [];
  return key === 'REVIEW' ? fs : fs.filter(f => f.fix_step === key);
}

/** WARNING·ERROR 단계의 무게: high(손실·재검토) · mid(확인 필요) · note(판정에 들어가지 않는 참고). 그 밖은 null. */
export function stepLevel(b, s) {
  if (!b) return null;
  if (b.status === 'ERROR') return 'high';
  if (b.status !== 'WARNING') return null;
  const fs = stepFindings(s, b.key);
  if (fs.length) return fs.map(levelOfFinding).reduce((a, c) => (LEVEL_RANK[c] > LEVEL_RANK[a] ? c : a), 'note');
  if (b.key === 'TERMS') return 'high';  // 기간별 가격의 경고는 '원가보다 낮음(손실)' 하나뿐이다
  return s?.approval ? 'note' : 'mid';
}

/** 담당자가 직접 고른 결과인지 (입력 오류가 아니라는 것을 알려 준다). */
const chosenByUser = b => (b.key === 'MARKET' && /유지$/.test(b.summary || '')) || (b.key === 'ANALYZE' && /알고 진행/.test(b.summary || ''));

/** 이 확인 사항이 어디서 어떻게 처리되는지 한 문장. */
export function flagResolution(b, s, level) {
  if (b.status === 'ERROR') return '이 단계에서 멈췄어요. 사유를 확인하고 새 청구서로 다시 시작하세요.';
  if (chosenByUser(b)) return b.key === 'MARKET'
    ? "담당자가 '그대로 유지'를 골라 진행했어요. 입력이 잘못된 것이 아니라 보고서에 '시장 범위 밖'으로 표시됩니다."
    : '담당자가 총액 불일치를 확인하고 진행하기로 했어요. 보고서에 그대로 남습니다.';
  if (s?.question?.step === 'REVIEW') return b.key === 'REVIEW'
    ? "아래 카드에서 항목마다 '고치기'(해당 단계로 돌아감) 또는 '사유를 적고 진행'을 고르세요."
    : "아래 승인 검토 카드에서 '고치기'를 고르면 이 단계로 돌아와 다시 계산해요.";
  if (!s?.approval) return "입력이 막힌 것은 아니에요. 마지막 '승인 검토' 단계에서 다시 모아 고치거나 사유를 남깁니다.";
  if (level === 'high') return "재검토 사유라 사유를 적어도 판정이 바뀌지 않아요. 가정값이나 할인율을 고쳐 다시 계산해야 '승인 권고'가 됩니다.";
  if (level === 'mid') return '조건부 사유예요. 승인 보고서에 사유와 함께 남습니다.';
  return '승인 판정에는 들어가지 않는 참고 사항이에요. 값이 실제와 맞는지만 확인하세요.';
}


const isDocs = s => Boolean(s?.docs?.length);
export const stepTitle = (b, s) => (b.key === 'ANALYZE' && isDocs(s) ? '문서 분석' : b.title);
export const resetLabel = s => (isDocs(s) ? '새 문서로 시작' : '새 청구서로 시작');

export function fieldPlaceholder(f, currency) {
  if (f.name === 'acquisition_amount') return currency === 'KRW' ? '예: 300,000,000 (원)' : currency === 'USD' ? '예: 240,000 (달러)' : '예: 240,000';
  if (/사내 인건비.*판관비/.test(f.label || '')) return '예: 50,000,000 (연간)';
  return f.placeholder || '';
}

const DOC_FILE = /\.(pdf|xlsx|xls|csv)$/i;
/** 부서 문서 파일명을 '01 구매팀'처럼 짧게. 전체 이름은 툴팁으로 남긴다. */
export function docLabel(name) {
  const m = String(name || '').match(/^(\d+)_([^_]+)_(.+)\.\w+$/);
  return m ? { short: `${m[1]} ${m[2]}`, title: m[3] } : { short: String(name || '').replace(DOC_FILE, ''), title: String(name || '') };
}

/**
 * 가정값 칸의 근거 문구를 나눈다. 서버 형식: '문서1 · 문서2 · 사내 문서 · 문장 교차 확인 일치 (문서 32장)'.
 * 문서 → docs, '문장 교차 확인 일치/불일치' → check, 그 밖의 문구(외부 기준·예시값 안내) → notes.
 */
export function parseHint(hint) {
  const out = { docs: [], grade: '', check: null, notes: [] };
  for (const raw of String(hint || '').split(' · ').map(x => x.trim()).filter(Boolean)) {
    const prose = raw.match(/^문장 교차 확인 (일치|불일치)\s*(?:\((.*)\))?\s*(.*)$/);
    if (prose) {
      const inner = (prose[2] || '').replace(/^.*\.(pdf|xlsx|xls|csv)\s*/i, '');  // 괄호 안 파일명은 빼고 값만
      out.check = { ok: prose[1] === '일치', value: inner, rest: prose[3] || '' };
    } else if (DOC_FILE.test(raw)) out.docs.push(raw);
    else if (/^사내 문서/.test(raw)) {
      out.grade = '사내 문서';
      const extra = raw.replace(/^사내 문서\s*/, '').replace(/^\((.*)\)$/, '$1');
      if (extra) out.notes.push(extra);
    } else out.notes.push(raw);
  }
  return out;
}


export const RV_ACTION_HINT = { apply: '그 자리에서 다시 계산', fix: '해당 단계로 돌아가기', proceed: '사유를 골라 진행' };

/** 아직 결정하지 않은 막는 것 수. 이대로 진행은 사유 칩, 기타는 짧은 글까지 있어야 결정된 것. */
export function reviewRemaining(blocks) {
  return blocks.filter(b => {
    if (!b.value) return true;
    if (b.value !== 'proceed') return false;
    if (!b.chip) return true;
    return b.chip === 'other' && !String(b.text || '').trim();
  }).length;
}

// ------------------------------------------------------------------ 이전 단계로 돌아가기 · 고치러 온 이유
// 서버(orchestrator.back_target)와 같은 규칙: 담당자가 이미 답한 단계 중 바로 앞의 것으로 돌아간다
export const BACK = '__back__';
const BACK_ORDER = ['MISSING', 'ASSUMPTIONS', 'MARKET', 'TERMS', 'REVIEW'];

/** 이 질문에서 돌아갈 단계 키 (없으면 null). */
export function backTarget(s, step) {
  const i = BACK_ORDER.indexOf(step);
  if (i <= 0) return null;
  const done = new Set(s?.answered || []);
  return [...BACK_ORDER.slice(0, i)].reverse().find(k => done.has(k)) || null;
}


const FIX_STEP_ORDER = ['누락 확인', '기준표 확인', '가정값 확인', '시장 비교', '기간별 가격'];

/** 승인 검토 완료 버튼 문구와 안내: 고치기를 하나라도 골랐으면 '…단계로 돌아가 고치기'. */
export function reviewSubmit(decisions, submitLabel) {
  const steps = decisions.filter(d => d.value === 'fix' && d.step).map(d => d.step);
  if (!steps.length) return { fix: false, label: submitLabel, note: '' };
  const rank = t => { const i = FIX_STEP_ORDER.indexOf(t); return i < 0 ? 99 : i; };
  const first = [...steps].sort((a, b) => rank(a) - rank(b))[0];
  return { fix: true, label: `'${first}' 단계로 돌아가 고치기`,
    note: `고치기 ${steps.length}개 · '${first}' 단계부터 다시 계산한 뒤 이 화면으로 돌아와요. 보고서는 그다음에 만들어요` };
}


export const WAIT_HINTS = {
  ANALYZE: ['청구서의 시트와 표를 읽는 중', '금액·숫자를 가리고 AI에 항목 분류를 요청하는 중', '원가 합계와 청구 총액을 대조하는 중', '빠진 큰 비용이 있는지 확인하는 중'],
  MISSING: ['답변을 원가 항목에 반영하는 중', '다음에 확인할 값을 준비하는 중'],
  ASSUMPTIONS: ['가정값을 검증하는 중', '원가 서버에 원가·제안가 계산을 요청하는 중', '같은 GPU의 시장 공개가격을 조회하는 중', '사업자별 대표 가격으로 시장 위치를 계산하는 중'],
  SIMULATE: ['원가 서버에 계산을 요청하는 중'],
  MARKET: ['목표 마진을 조정해 다시 계산하는 중', '시장 위치를 다시 확인하는 중'],
  TERMS: ['장기계약 가격을 계산하는 중', '견적 근거서를 만드는 중']
};
export const STEP_TITLES = { ANALYZE: '청구서 분석', MISSING: '누락 확인', ASSUMPTIONS: '가정값 확인', SIMULATE: '원가 계산', MARKET: '시장 비교', TERMS: '기간별 가격', REVIEW: '승인 검토', REPORT: '견적 근거서' };
export const KIND_ICON = { think: '◆', tool: '⚙', ask: '?', answer: '✎', result: '✓', warn: '!' };


export function pendingSession(fileName, goal) {
  return {
    id: '', step: 'ANALYZE', question: null, events: [], goal: { terms_years: [3, 5], ...goal },
    board: STEP_ORDER.map(k => ({ key: k, title: STEP_TITLES[k], status: k === 'ANALYZE' ? 'RUNNING' : 'PENDING', summary: '', details: [] })),
    draft: { file_name: fileName }, assumptions: {}, final_items: []
  };
}

/** 응답 재생용: 이벤트 i번째까지 진행된 것처럼 보이는 단계 상태 */
export function boardAt(prevBoard, next, ev) {
  const order = next.board.map(b => b.key);
  const idx = order.indexOf(ev.step);
  const fin = st => ['DONE', 'WARNING', 'ERROR'].includes(st);
  return order.map((k, i) => {
    const before = prevBoard?.find(b => b.key === k) || { key: k, title: STEP_TITLES[k], status: 'PENDING', summary: '' };
    const after = next.board[i];
    if (i < idx && fin(after.status)) return { ...after };
    if (i === idx) return fin(before.status) ? { ...before } : { ...after, status: 'RUNNING', summary: before.summary || '' };
    return { ...before };
  });
}


export const isIssue = e => e?.kind === 'warn' || (e?.kind === 'ask' && e?.step === 'MISSING');
/** 진행 줄을 따라 내려갈지: 확인할 점이 한 번 나오면 그 줄이 밀려 올라가지 않게 멈춘다. */
export const followFeed = feed => !feed.some(isIssue);

export function hiddenFields(fields, values = {}, chosen) {
  const valueOf = f => values[f.name] ?? f.value;
  const byName = Object.fromEntries(fields.map(f => [f.name, f]));
  const hidden = [];
  for (const f of fields) {
    const only = f.show_for || [];
    if (!only.length) continue;
    let current;
    const key = f.name.includes(':') ? f.name.split(':').slice(1).join(':') : null;
    const ctl = key && (byName[`choice:${key}`] || byName[`finding:${key}`]);
    if (ctl) current = valueOf(ctl);
    else if (chosen !== undefined) current = chosen;
    else {
      const sel = fields.find(g => g !== f && g.type === 'select' && (g.options || []).some(o => only.includes(String(o.value))));
      current = sel ? valueOf(sel) : undefined;
    }
    if (!only.includes(String(current))) hidden.push(f.name);
  }
  return hidden;
}


const EVENT_DELAY = { think: 650, tool: 750, ask: 1200, answer: 350, result: 600, warn: 1800 };
/** 한 줄을 보여 주고 다음 줄까지 기다릴 시간. 누락·오류(주의)와 질문은 읽을 시간을 더 준다. */
export const eventDelay = ev => EVENT_DELAY[ev?.kind] || 500;
export const fileLabel = files => files.length > 1 ? `${files[0].name} 외 ${files.length - 1}개` : files[0]?.name || '';
export function fmtElapsed(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초`;
}
