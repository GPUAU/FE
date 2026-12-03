/* 원가 에이전트 화면 (원가·제안가 › 청구서로 산정).
 * 시작 → 진행(단계 표시줄 + 질문 카드 + 확인된 내용) → 결과.
 * 에이전트(cost-agent /agent/v1/agent/sessions)가 단계를 진행하고, 이 화면은 상태를 그리기만 한다. 숫자 계산은 서버가 한다.
 */
import { createProgressPlayback } from './agent-progress-playback.mjs?v=hold5-1127';
import { AGENT_BASE, toCostForm, applyToForm, markMissing, requestJson, UPLOAD_LIMITS, errorMessage, NETWORK_MESSAGE } from './bill-import.mjs?v=noint1130';
import { reportBasis } from './gpuaas-simulator/report-sensitivity.mjs?v=term-basis1204';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STEP_ORDER = ['ANALYZE', 'MISSING', 'ASSUMPTIONS', 'SIMULATE', 'MARKET', 'TERMS', 'REVIEW', 'REPORT'];
const STATUS_LABEL = { PENDING: '대기', RUNNING: '진행 중', WAITING: '확인 필요', DONE: '완료', WARNING: '완료 · 확인 사항', ERROR: '중단' };
const KIND_LABEL = { think: '판단', tool: '도구', ask: '질문', answer: '답변', result: '결과', warn: '주의' };
const ITEM_LABEL = {
  ELECTRICITY: '전기료', RACK_FACILITY: '랙·상면', RENT: '임차료·공간', NETWORK_STORAGE: '네트워크·스토리지', OPERATIONS: '운영·유지보수',
  MEMORY: '메모리', GPU: 'GPU 임차', ACQUISITION: '취득비(1회)', OTHER: '기타'
};
const MAPPER_LABEL = { llm: 'AI 분류', rules: '키워드 규칙', template: '저장된 양식' };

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

// ------------------------------------------------------------------ 시작 화면
export function renderStart(models = []) {
  return `<section class="ca ca-start" aria-label="원가 에이전트 시작">
    <div class="ca-start-card">
      <header class="ca-section-head"><div><p class="ca-eyebrow">청구서 기반 산정</p><h2>청구서 등록</h2><p class="ca-desc">임차료·전력비 등 청구 내역을 바탕으로 원가와 제안가를 계산합니다.</p></div><span class="ca-stage-label">새 분석</span></header>
      <label class="ca-drop" data-ca-drop tabindex="0" role="button" aria-label="청구서 파일 선택">
        <input type="file" accept=".xlsx,.csv,.pdf" data-ca-file multiple hidden>
        <span class="ca-document" aria-hidden="true"><svg viewBox="0 0 48 56" fill="none"><path d="M8 2h22l12 12v38a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"/><path d="M30 2v12h12M15 25h18M15 32h18M15 39h10"/></svg></span>
        <strong>청구서·부서 문서를 여기에 놓으세요</strong>
        <span class="ca-upload-sub">또는 <span class="ca-file-action">파일 선택</span></span>
        <small>XLSX, CSV, PDF (스캔본은 서버 안에서 OCR) · 파일당 최대 5MB · 여러 개를 함께 올리면 원가 기준표로 합칩니다</small>
        <span class="ca-file" data-ca-filename aria-live="polite"></span>
      </label>
      <div class="ca-start-footer"><span>파일 등록 후 분석을 시작할 수 있습니다.</span><button type="button" class="ca-btn ca-btn-primary" data-ca-start disabled>청구서 분석 시작 <span aria-hidden="true">→</span></button></div>
      <div class="ca-error" data-ca-error role="alert"></div>
    </div>
    <aside class="ca-start-aside" aria-label="산정 안내">
      <div class="ca-aside-heading"><span class="ca-aside-rule"></span><p>분석 후 확인할 내용</p></div>
      <dl class="ca-deliverables">
        <div><dt><span>01</span>항목별 원가</dt><dd>청구 항목 분류, 총액 대조와 누락 비용 확인</dd></div>
        <div><dt><span>02</span>제안가와 시장 비교</dt><dd>운영 조건과 목표 마진을 반영한 가격 검토</dd></div>
        <div><dt><span>03</span>계약 기간별 가격</dt><dd>3년·5년 계약 조건에 따른 제안가 비교</dd></div>
      </dl>
      <div class="ca-report-note"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h8"/></svg><div><strong>견적 근거서</strong><p>계산 가정과 검토 기록을<br>엑셀 파일로 내려받습니다.</p></div><span>XLSX</span></div>
      <details class="ca-data-note"><summary>청구서 데이터는 어떻게 처리되나요?</summary><p>금액·숫자·식별자는 가리고 항목명만 AI에 보냅니다. 원가 계산은 내부 원가 서버가 합니다.</p></details>
    </aside>
  </section>`;
}

// ------------------------------------------------------------------ 단계 표시줄
/** 단계 아래 한 줄 요약: 길면 첫 구절만 보이고 전체는 툴팁으로 둔다. */
export function shortSummary(text) {
  const s = String(text || '');
  if (s.length <= 24) return s;
  return s.split(' · ')[0];
}
const DOT_ICONS = '<svg class="ca-ic ca-ic-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l3 3 6-6.4"/></svg>'
  + '<span class="ca-ic ca-ic-warn" aria-hidden="true">!</span><span class="ca-ic ca-ic-err" aria-hidden="true">×</span>';

function stepHead(p, s) {
  if (p.finished) {
    const n = s?.approval ? (s.approval.findings?.length || s.approval.reasons?.length || 0) : 0;
    return `<span class="ca-head-ic" data-status="${n ? 'WARNING' : 'DONE'}" aria-hidden="true"></span><strong>${n ? `완료 · 확인할 점 ${n}개` : '모든 단계를 마쳤습니다'}</strong>`;
  }
  const st = p.current?.status || 'RUNNING';
  return `<span class="ca-head-ic" data-status="${esc(st)}" aria-hidden="true"></span><strong>${esc(p.current?.title || '준비 중')}</strong><span class="ca-state" data-status="${esc(st)}">${esc(STATUS_LABEL[st] || '진행 중')}</span>`;
}

// ------------------------------------------------------------------ 확인 사항 등급
// 서버는 단계마다 WARNING과 사유(details)를 보내고, 승인 검토에서 발견 사항마다 등급(재검토·조건부)과 고칠 단계(fix_step)를 준다.
// 화면은 이 둘을 이어서 '!'가 얼마나 무거운지(빨강·주황·회색)와, 어디서 어떻게 처리되는지를 보여 준다.
const LEVEL_OF = { 재검토: 'high', 조건부: 'mid' };
const LEVEL_RANK = { note: 1, mid: 2, high: 3 };
const FLAG_LABEL = { high: '재검토 필요', mid: '확인 필요', note: '참고' };
const levelOfFinding = f => LEVEL_OF[f?.level] || 'mid';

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

function flagButton(b, s, open) {
  const level = stepLevel(b, s);
  if (!level) return '';
  return `<button type="button" class="ca-step-flag" data-level="${level}" data-ca-flag="${esc(b.key)}" aria-expanded="${open === b.key}" aria-controls="ca-flag-panel">${FLAG_LABEL[level]}</button>`;
}

/** 단계 표시줄 아래: 고른 단계의 사유와 처리 방법. */
export function renderFlagPanel(s, open) {
  const b = (s?.board || []).find(x => x.key === open);
  const level = b && stepLevel(b, s);
  if (!level) return '';
  const fs = stepFindings(s, b.key);
  const seen = b.key === 'REVIEW' ? [] : (b.details || []).filter(Boolean);
  const lines = seen.map(t => `<li><span class="ca-lv" data-level="${level === 'high' && !fs.length ? 'high' : 'note'}">에이전트 확인</span><span>${esc(t)}</span></li>`)
    .concat(fs.map(f => `<li><span class="ca-lv" data-level="${levelOfFinding(f)}">${esc(f.level)}</span><span>${esc(f.message)}${f.reason ? `<small>진행 사유: ${esc(f.reason)}</small>` : ''}</span></li>`));
  return `<div class="ca-flag-panel" data-level="${level}" role="region" aria-label="${esc(b.title)} 확인 사항">
    <div class="ca-flag-head"><b>${esc(b.title)}</b><span class="ca-lv" data-level="${level}">${FLAG_LABEL[level]}</span>
      <button type="button" class="ca-flag-close" data-ca-flag="${esc(b.key)}" aria-label="닫기">×</button></div>
    ${lines.length ? `<ul>${lines.join('')}</ul>` : ''}
    <p>${esc(flagResolution(b, s, level))}</p>
  </div>`;
}

/** 부서 문서로 시작한 세션은 '청구서' 대신 '문서'로 부른다. */
const isDocs = s => Boolean(s?.docs?.length);
const stepTitle = (b, s) => (b.key === 'ANALYZE' && isDocs(s) ? '문서 분석' : b.title);
const resetLabel = s => (isDocs(s) ? '새 문서로 시작' : '새 청구서로 시작');

export function renderStepper(s, open = null) {
  const p = progressOf(s);
  const board = s.board || [];
  return `<div class="ca-progress" aria-label="진행 상황"${p.finished ? ' data-finished' : ''}>
    <div class="ca-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.pct}"><i style="width:${p.pct}%"></i></div>
    <div class="ca-progress-top"><div class="ca-head">${stepHead(p, s)}</div>
      <div class="ca-meta"><span class="ca-elapsed" data-ca-elapsed></span><span class="ca-pct">${p.finished ? `${p.done}/${p.total} 단계` : `${p.done}/${p.total} 단계 · ${p.pct}%`}</span></div></div>
    <ol class="ca-steps">${board.map((b, i) => `<li data-status="${esc(b.status)}" data-level="${stepLevel(b, s) || ''}"${b.key === s.step ? ' aria-current="step"' : ''}>
      <span class="ca-line" aria-hidden="true"><i></i></span>
      <span class="ca-dot" aria-hidden="true"><span class="ca-ic ca-num">${i + 1}</span>${DOT_ICONS}</span>
      <span class="ca-step-title">${esc(stepTitle(b, s))}</span>
      <span class="ca-step-sum" title="${esc(b.summary || '')}">${esc(shortSummary(b.summary) || STATUS_LABEL[b.status] || '')}</span>
      <span class="ca-flag-slot">${flagButton(b, s, open)}</span></li>`).join('')}</ol>
    <div class="ca-flag-panel-slot" id="ca-flag-panel">${renderFlagPanel(s, open)}</div>
  </div>`;
}

// ------------------------------------------------------------------ 질문 카드
function fieldPlaceholder(f, currency) {
  if (f.name === 'acquisition_amount') return currency === 'KRW' ? '예: 300,000,000 (원)' : currency === 'USD' ? '예: 240,000 (달러)' : '예: 240,000';
  if (/사내 인건비.*판관비/.test(f.label || '')) return '예: 50,000,000 (연간)';
  return f.placeholder || '';
}
function fieldInput(f, currency) {
  const id = `ca-f-${esc(f.name)}`;
  const value = f.value ?? '';
  const control = f.type === 'select'
    ? `<select id="${id}" name="${esc(f.name)}">${f.value == null ? '<option value="">선택</option>' : ''}${f.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
    : `<input id="${id}" name="${esc(f.name)}" type="${f.type === 'number' ? 'number' : 'text'}" step="any" placeholder="${esc(fieldPlaceholder(f, currency))}" value="${esc(value)}" ${f.required ? 'required' : ''}>`;
  return `<label class="ca-field" for="${id}" data-show-for="${esc((f.show_for || []).join(','))}"><span>${esc(f.label)}</span>${control}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;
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

/** 가정값 표의 한 줄: 항목 · 값 · 근거 문서 · 교차 확인. 근거가 문서가 아니면(제안값 안내 등) 그 문구를 그대로 둔다. */
function fieldRow(f, currency) {
  const id = `ca-f-${esc(f.name)}`;
  const value = f.value ?? '';
  const control = f.type === 'select'
    ? `<select id="${id}" name="${esc(f.name)}">${f.value == null ? '<option value="">선택</option>' : ''}${f.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
    : `<input id="${id}" name="${esc(f.name)}" type="${f.type === 'number' ? 'number' : 'text'}" step="any" placeholder="${esc(fieldPlaceholder(f, currency))}" value="${esc(value)}" ${f.required ? 'required' : ''}>`;
  const h = parseHint(f.hint);
  const docs = h.docs.map(d => { const l = docLabel(d); return `<span class="ca-src-doc" title="${esc(d)}">${esc(l.short)}</span>`; }).join('');
  const check = h.check
    ? `<span class="ca-src-check" data-ok="${h.check.ok}">${h.check.ok ? '문장과 일치' : '표와 문장 다름'}${h.check.value ? ` · ${esc(h.check.value)}` : ''}</span>${h.check.rest ? `<small>${esc(h.check.rest)}</small>` : ''}`
    : '';
  const notes = h.notes.map(n => `<small>${esc(n)}</small>`).join('');
  return `<label class="ca-field ca-frow" for="${id}" data-show-for="${esc((f.show_for || []).join(','))}">
    <span class="ca-frow-k">${esc(f.label)}</span>${control}
    <span class="ca-frow-src">${docs || (h.grade ? '' : '<span class="ca-muted">—</span>')}${notes}</span>
    <span class="ca-frow-check">${check}</span></label>`;
}

// ------------------------------------------------------------------ 승인 검토 카드
// 막는 것(재검토)은 '제안대로 고치기 / 돌아가서 고치기 / 이대로 진행(사유 칩)' 중 하나, 참고(조건부)는 확인만 (보고서에 단서로).
const isReview = q => q.step === 'REVIEW' && q.fields.some(f => f.meta?.kind);
const RV_ACTION_HINT = { apply: '그 자리에서 다시 계산', fix: '해당 단계로 돌아가기', proceed: '사유를 골라 진행' };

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

function backButton(s, q) {
  const to = backTarget(s, q.step);
  if (!to) return '';
  const title = s?.board?.find(b => b.key === to)?.title || STEP_TITLES[to] || to;
  return `<button type="button" class="ca-btn ca-btn-text ca-back" data-back title="넣었던 값은 그대로 채워져 있어요">← '${esc(title)}' 단계로 돌아가기</button>`;
}

/** 승인 검토에서 '돌아가서 고치기'로 온 단계: 무엇 때문에 왔고 여기서 무엇을 바꾸면 되는지. */
export function renderFixContext(s, q) {
  const items = (s?.fix_context || []).filter(x => x.step === q.step);
  if (!items.length) return '';
  return `<div class="ca-fixctx" role="note"><p class="ca-fixctx-k">승인 검토에서 고치러 왔어요</p>
    <ol>${items.map(x => `<li><b>${esc(x.message)}</b><span>→ ${esc(x.todo)}</span></li>`).join('')}</ol>
    <small>고친 뒤 계속하면 다시 승인 검토로 돌아가요.</small></div>`;
}

// 고치기를 고르면 완료 버튼이 보고서를 만들지 않고 그 단계로 돌아간다. 여러 개면 서버가 가장 앞 단계로 간다 (FIX_ORDER)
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

export function renderReview(q, s) {
  const byName = Object.fromEntries(q.fields.map(f => [f.name, f]));
  const findings = q.fields.filter(f => f.name.startsWith('finding:'));
  const blocks = findings.filter(f => f.meta.kind === 'block');
  const notes = findings.filter(f => f.meta.kind !== 'block');
  const metaFields = q.fields.filter(f => f.meta?.group === 'report');  // 보고서 표지 기재 정보 (비우면 기입 칸)
  const code = f => f.name.split(':').slice(1).join(':');
  const r = s?.simulation || {};
  const verdict = s?.approval?.verdict || (blocks.length ? '재검토' : notes.length ? '조건부' : '승인 권고');
  const left = reviewRemaining(blocks.map(f => ({ value: f.value, chip: byName[`reason:${code(f)}`]?.value, text: byName[`reason_text:${code(f)}`]?.value })));
  const blockCard = f => {
    const c = code(f), m = f.meta, sug = m.suggestion;
    const chipF = byName[`reason:${c}`], textF = byName[`reason_text:${c}`];
    return `<article class="ca-rv-item" data-code="${esc(c)}">
      <div class="ca-rv-row"><span class="ca-rv-level">${esc(m.level || '재검토')}</span><p class="ca-rv-msg">${esc(m.message)}</p></div>
      ${m.todo ? `<p class="ca-rv-todo" data-rv-when-fix="${esc(f.name)}" ${f.value === 'fix' ? '' : 'hidden'}>→ '${esc(m.fix_step)}'에서: ${esc(m.todo)}</p>` : ''}
      ${sug ? `<div class="ca-rv-sug"><span class="ca-rv-sug-k">권장 조치</span><div><b>${esc(sug.label)}</b><small>${esc(sug.effect)}</small></div></div>` : ''}
      <input type="hidden" name="${esc(f.name)}" value="${esc(f.value ?? '')}" data-rv data-fix-step="${esc(m.fix_step || '')}">
      <div class="ca-rv-actions" role="radiogroup" aria-label="처리 방법">${f.options.map(o => `<button type="button" class="ca-rv-act" role="radio" data-rv-set="${esc(f.name)}" data-value="${esc(o.value)}" aria-pressed="${String(o.value) === String(f.value)}"><b>${esc(o.label)}</b><small>${esc(o.value === 'fix' && m.fix_step ? `'${m.fix_step}' 단계로` : RV_ACTION_HINT[o.value] || '')}</small></button>`).join('')}</div>
      ${chipF ? `<div class="ca-rv-chips" data-rv-when="${esc(f.name)}" ${f.value === 'proceed' ? '' : 'hidden'}><span>진행 사유</span>${chipF.options.map(o => `<label class="ca-chip"><input type="radio" name="${esc(chipF.name)}" value="${esc(o.value)}" data-rv ${String(o.value) === String(chipF.value) ? 'checked' : ''}><span>${esc(o.label)}</span></label>`).join('')}
        ${textF ? `<input type="text" class="ca-rv-text" name="${esc(textF.name)}" value="${esc(textF.value ?? '')}" placeholder="사유를 짧게 적어 주세요" maxlength="80" data-rv data-rv-other="${esc(chipF.name)}" ${chipF.value === 'other' ? '' : 'hidden'}>` : ''}</div>` : ''}
    </article>`;
  };
  const noteRow = f => {
    const canFix = f.options.some(o => o.value === 'fix');
    return `<li class="ca-rv-note" data-code="${esc(code(f))}"><span>${esc(f.meta.message)}${canFix && f.meta.todo ? `<small class="ca-rv-todo" data-rv-when-fix="${esc(f.name)}" ${f.value === 'fix' ? '' : 'hidden'}>→ '${esc(f.meta.fix_step)}'에서: ${esc(f.meta.todo)}</small>` : ''}</span>
      <input type="hidden" name="${esc(f.name)}" value="${esc(f.value ?? 'ack')}" data-rv data-fix-step="${esc(f.meta.fix_step || '')}">
      ${canFix ? `<button type="button" class="ca-btn ca-btn-text ca-rv-fix" data-rv-toggle="${esc(f.name)}" aria-pressed="${f.value === 'fix'}" title="'${esc(f.meta.fix_step)}' 단계로 돌아가 고쳐요">고치기 →</button>` : ''}</li>`;
  };
  return `<div class="ca-card ca-question ca-review" role="form" aria-label="${esc(q.title)}" data-qid="${esc(q.id)}">
    <p class="ca-step-label">STEP ${STEP_ORDER.indexOf('REVIEW') + 1} · 승인 검토 · 담당자 확인</p>
    <div class="ca-rv-head"><h3>승인 전 확인</h3><span class="ca-rv-verdict" data-verdict="${esc(verdict)}">${esc(verdict)}</span></div>
    <dl class="ca-rv-summary"><div><dt>막는 것</dt><dd>${blocks.length}건</dd></div><div><dt>참고</dt><dd>${notes.length}건</dd></div>${r.candidatePrice != null ? `<div><dt>제안가</dt><dd>${usd(r.candidatePrice)}</dd></div><div><dt>시간당 원가</dt><dd>${usd(r.hourlyCost)}</dd></div>` : ''}</dl>
    ${blocks.length ? `<section class="ca-rv-section"><h4><i class="ca-rv-mark" data-kind="block" aria-hidden="true"></i>막는 것 <small>고칠지, 그대로 진행할지 골라 주세요</small></h4>${blocks.map(blockCard).join('')}</section>` : ''}
    ${notes.length ? `<section class="ca-rv-section"><h4><i class="ca-rv-mark" aria-hidden="true"></i>참고 <small>보고서에 단서로 들어가요 · 고칠 것만 고르세요</small></h4><ul class="ca-rv-notes">${notes.map(noteRow).join('')}</ul></section>` : ''}
    ${metaFields.length ? `<section class="ca-rv-section ca-rv-meta"><h4>보고서 표지 정보 <small>비우면 보고서에 기입 칸으로 남아요</small></h4><div class="ca-rv-fields">${metaFields.map(f => `<label class="ca-rv-field"><span>${esc(f.label)}</span><input type="${f.name.startsWith('schedule_') ? 'date' : 'text'}" class="ca-rv-text" name="${esc(f.name)}" value="${esc(f.value ?? '')}" placeholder="${esc(f.hint || '')}" maxlength="60" data-rv></label>`).join('')}</div></section>` : ''}
    ${(() => {
      const sub = reviewSubmit(findings.map(f => ({ value: f.value ?? (f.meta.kind === 'block' ? '' : 'ack'), step: f.meta.fix_step })), q.submit_label);
      return `<div class="ca-actions ca-rv-foot"${sub.fix ? ' data-mode="fix"' : ''}>${backButton(s, q)}<span class="ca-rv-left" aria-live="polite">${left ? `막는 것 ${left}개 남음` : sub.fix ? esc(sub.note) : '모두 정했어요'}</span><button type="button" class="ca-btn ca-btn-primary" data-submit data-label="${esc(q.submit_label)}" ${left ? 'disabled' : ''}>${esc(sub.label)}</button></div>`;
    })()}
    <div class="ca-error" role="alert"></div>
  </div>`;
}

/** 승인 검토 카드의 상태를 화면에 맞춘다 (사유 칩 보이기·남은 수·완료 버튼). */
function syncReview(card) {
  const blocks = [];
  card.querySelectorAll('.ca-rv-item').forEach(item => {
    const hidden = item.querySelector('input[type="hidden"][data-rv]');
    const chips = item.querySelector('.ca-rv-chips');
    if (chips) chips.hidden = hidden.value !== 'proceed';
    const chip = item.querySelector('.ca-rv-chips input[type="radio"]:checked')?.value;
    const text = item.querySelector('.ca-rv-text');
    if (text) text.hidden = chip !== 'other';
    item.querySelectorAll('[data-rv-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === hidden.value)));
    blocks.push({ value: hidden.value, chip, text: text?.value });
  });
  card.querySelectorAll('[data-rv-when-fix]').forEach(el => {  // 고치기를 고른 항목만 '어디서 무엇을' 보인다
    const input = [...card.querySelectorAll('input[type="hidden"][data-rv]')].find(x => x.name === el.dataset.rvWhenFix);
    el.hidden = input?.value !== 'fix';
  });
  const left = reviewRemaining(blocks);
  const btn = card.querySelector('[data-submit]');
  const decisions = [...card.querySelectorAll('input[type="hidden"][data-fix-step]')].map(el => ({ value: el.value, step: el.dataset.fixStep }));
  const sub = reviewSubmit(decisions, btn?.dataset.label || '');
  if (btn) { btn.disabled = left > 0; btn.textContent = sub.label; }
  card.querySelector('.ca-rv-foot')?.toggleAttribute('data-mode', false);
  if (sub.fix) card.querySelector('.ca-rv-foot')?.setAttribute('data-mode', 'fix');
  const tag = card.querySelector('.ca-rv-left');
  if (tag) tag.textContent = left ? `막는 것 ${left}개 남음` : sub.fix ? sub.note : '모두 정했어요';
}

/** 가정값 확인처럼 근거가 붙은 칸이 여럿이면 표로 보인다 (칸마다 출처를 한 줄에 읽게). */
const asTable = q => q.step === 'ASSUMPTIONS' && !q.options.length && q.fields.length >= 4;

export function renderQuestion(q, s) {
  if (isReview(q)) return renderReview(q, s);
  // <form>을 쓰지 않는다 (다른 form 안에 들어가도 안전하게). 모든 버튼은 type="button".
  const stepNo = STEP_ORDER.indexOf(q.step) + 1;
  const stepTitle = s?.board?.find(b => b.key === q.step)?.title || '';
  const choose = q.options.length && q.fields.length;   // 선택 후 입력
  const opts = choose
    ? `<div class="ca-opts" role="radiogroup">${q.options.map((o, i) => `<button type="button" class="ca-opt" role="radio" data-choice="${esc(o.value)}" aria-pressed="${i === 0}" aria-checked="${i === 0}"><b>${esc(o.label)}</b>${o.description ? `<small>${esc(o.description)}</small>` : ''}</button>`).join('')}</div>`
    : q.options.length ? `<div class="ca-actions">${q.options.map((o, i) => `<button type="button" class="ca-btn ${i === 0 ? 'ca-btn-primary' : 'ca-btn-ghost'}" data-choice="${esc(o.value)}" data-submit><span>${esc(o.label)}</span>${o.description ? `<small>${esc(o.description)}</small>` : ''}</button>`).join('')}</div>` : '';
  return `<div class="ca-card ca-question" role="form" aria-label="${esc(q.title)}" data-qid="${esc(q.id)}">
    <p class="ca-step-label">STEP ${stepNo} · ${esc(stepTitle)} · 담당자 확인</p>
    ${renderFixContext(s, q)}
    <h3>${esc(q.title)}</h3>
    <p class="ca-desc">${esc(q.text)}</p>
    ${opts}
    ${q.fields.length ? (asTable(q)
      ? `<div class="ca-ftable" role="group" aria-label="${esc(q.title)}"><div class="ca-ftable-head" aria-hidden="true"><span>항목</span><span>값</span><span>근거 문서</span><span>교차 확인</span></div>${q.fields.map(f => fieldRow(f, q.fields.find(field => field.name === 'acquisition_currency')?.value)).join('')}</div>`
      : `<div class="ca-fields">${q.fields.map(f => fieldInput(f, q.fields.find(field => field.name === 'acquisition_currency')?.value)).join('')}</div>`) : ''}
    ${q.fields.length ? `<div class="ca-actions">${backButton(s, q)}<button type="button" class="ca-btn ca-btn-primary" data-submit>${esc(q.submit_label)}</button></div>` : backButton(s, q) ? `<div class="ca-actions">${backButton(s, q)}</div>` : ''}
    <div class="ca-error" role="alert"></div>
  </div>`;
}

// 서버가 일하는 동안 보여 줄 단계별 작업 문구 (실제 처리 순서와 같다)
export const WAIT_HINTS = {
  ANALYZE: ['청구서의 시트와 표를 읽는 중', '금액·숫자를 가리고 AI에 항목 분류를 요청하는 중', '원가 합계와 청구 총액을 대조하는 중', '빠진 큰 비용이 있는지 확인하는 중'],
  MISSING: ['답변을 원가 항목에 반영하는 중', '다음에 확인할 값을 준비하는 중'],
  ASSUMPTIONS: ['가정값을 검증하는 중', '원가 서버에 원가·제안가 계산을 요청하는 중', '같은 GPU의 시장 공개가격을 조회하는 중', '사업자별 대표 가격으로 시장 위치를 계산하는 중'],
  SIMULATE: ['원가 서버에 계산을 요청하는 중'],
  MARKET: ['목표 마진을 조정해 다시 계산하는 중', '시장 위치를 다시 확인하는 중'],
  TERMS: ['장기계약 가격을 계산하는 중', '견적 근거서를 만드는 중']
};
const STEP_TITLES = { ANALYZE: '청구서 분석', MISSING: '누락 확인', ASSUMPTIONS: '가정값 확인', SIMULATE: '원가 계산', MARKET: '시장 비교', TERMS: '기간별 가격', REVIEW: '승인 검토', REPORT: '견적 근거서' };
const KIND_ICON = { think: '◆', tool: '⚙', ask: '?', answer: '✎', result: '✓', warn: '!' };

export function renderLive(s, { feed = [], waiting = false, hint = '', completed = false } = {}) {
  const step = s.board?.find(b => b.key === s.step);
  const lines = feed.map((e, i) => `<li data-kind="${esc(e.kind)}" class="ca-live-in"${i === feed.length - 1 && !waiting ? ' aria-current="true"' : ''}><i aria-hidden="true">${esc(KIND_ICON[e.kind] || '·')}</i><b>${esc(KIND_LABEL[e.kind] || e.kind)}</b><span>${esc(e.message)}</span></li>`).join('');
  return `<div class="ca-card ca-live" aria-live="polite" aria-busy="${!completed}">
    <div class="ca-live-head"><span class="ca-orb" aria-hidden="true"><i></i><i></i><i></i></span>
      <div><p class="ca-step-label">${completed ? '처리 내역' : '에이전트 작업 중'}</p><h3>${esc(step?.title || '준비 중')}</h3></div></div>
    <ol class="ca-live-feed">${lines}${waiting ? `<li class="ca-live-wait"><i aria-hidden="true">…</i><span class="ca-live-hint">${esc(hint)}</span><span class="ca-dots" aria-hidden="true"><b></b><b></b><b></b></span></li>` : ''}</ol>
    ${completed ? '<div class="ca-playback-controls"><span data-ca-playback-status role="timer">처리 내역 표시 중</span><div><button type="button" class="ca-btn ca-btn-ghost" data-ca-playback-pause aria-pressed="false">일시정지</button><button type="button" class="ca-btn ca-btn-primary" data-ca-playback-next>다음</button></div></div>' : ''}
    <div class="ca-shimmer" aria-hidden="true"></div>
  </div>`;
}

/** 첫 분석 전에 보여 줄 임시 세션 (모든 단계 대기, 분석 진행 중) */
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

export function renderBusy(label) {
  return `<div class="ca-card ca-busy" aria-live="polite"><span class="ca-spinner" aria-hidden="true"></span><div><h3>${esc(label)}</h3><p class="ca-desc">AI 분류와 원가 계산을 진행하고 있어요. 보통 10~20초 걸립니다.</p></div></div>`;
}

// ------------------------------------------------------------------ 원가 기준표 (여러 부서 문서)
const CELL_LABEL = {
  rack: '랙·상면 사용료', rent: '공간 임대료', electricity: '전력·냉각', network: '회선·스토리지',
  operations: '운영비 (청구서 운영비 + 사내 인건비·판관비)', gpu_lease: 'GPU 임차', memory: '메모리', other: '기타',
  acquisition: '서버·GPU 취득비', gpu_model: 'GPU 모델', gpu_count: 'GPU 수', depreciation_years: '감가상각 연수',
  utilization: '유료 가동률', pricing_method: '마진 방식', target_rate: '목표 마진', fx_krw_per_usd: '환율 (원/달러)',
  discount_3: '3년 약정 할인', discount_5: '5년 약정 할인',
  plan_annual_cost: '검산 연간 원가', plan_hourly_cost: '검산 시간당 원가', plan_price: '검산 시간당 판매가', plan_price_usd: '검산 달러 판매가'
};
const CORE_CELLS = ['rack', 'electricity', 'network', 'operations', 'acquisition'];
const CELL_STATUS = { filled: '채움', included: '다른 요금에 포함', excluded: '제외', empty: '빈칸', conflict: '충돌' };
const METHOD_LABEL = { REVENUE_MARGIN: '매출 기준 이익률', COST_MARKUP: '원가 가산율' };

function cellValue(c) {
  if (c.status === 'conflict') return (c.candidates || []).map(x => `${esc(x.text)} <small>(${esc(x.doc)})</small>`).join(' · ');
  if (c.value == null || c.value === '') return '—';
  if (c.unit === '%') return `${Math.round(Number(c.value) * 1000) / 10}%`;
  if (c.unit === '원' || c.currency === 'KRW') return esc(money(c.value, 'KRW'));
  if (c.unit === 'method') return esc(METHOD_LABEL[c.value] || c.value);
  if (typeof c.value === 'number') return `${esc(c.value.toLocaleString('ko-KR'))}${esc(c.unit === 'KRW/USD' ? '원/달러' : c.unit || '')}`;
  return esc(c.value);
}

// 가정값 카드의 칸 → 기준표 칸. 담당자가 가정값을 고치면 기준표에도 고친 값이 보여야 한다.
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
const plainValue = c => (c.unit === '원' || c.currency === 'KRW' || c.unit === '%' || c.unit === 'method' || typeof c.value === 'number' ? cellValue(c) : esc(c.value));
const changedValue = o => (o.to.currency && o.to.currency !== 'KRW' && o.to.unit !== '원' ? esc(money(o.to.value, o.to.currency)) : plainValue(o.to));

/** 원가 기준표: 칸마다 값 · 상태 · 출처 문서 · 등급 · 메모. 빈 비핵심 칸은 뺀다. 담당자가 고친 칸은 빨간 글씨로 문서 값 → 고친 값. */
export function renderSheet(s) {
  const cells = s?.sheet?.cells;
  if (!cells) return '';
  const over = sheetOverrides(s);
  const rows = Object.values(cells).filter(c => c.status !== 'empty' || CORE_CELLS.includes(c.key) || over[c.key]).map(c => {
    const docs = [...new Set((c.sources || []).map(x => x.doc))];
    const o = over[c.key];
    const fixed = o ? '' : s.sheet_answers?.[c.key] ? ' <span class="ca-tag">담당자 확인</span>' : '';
    const docValue = c.value == null || c.value === '' ? '빈칸' : cellValue(c);
    const value = o ? `<b class="ca-changed">${changedValue(o)}</b><small>문서 값 <s>${docValue}</s></small>` : cellValue(c);
    const note = o ? `가정값 확인에서 ${docValue} → ${changedValue(o)}로 수정. 원가 계산에는 고친 값을 썼습니다.${c.note ? `<small>${esc(c.note)}</small>` : ''}` : esc(c.note || '');
    return `<tr data-status="${esc(c.status)}"${o ? ' data-changed' : ''}><th scope="row">${esc(CELL_LABEL[c.key] || c.key)}${fixed}</th><td>${value}</td>
      <td><span class="ca-cell-status">${o ? '담당자 수정' : esc(CELL_STATUS[c.status] || c.status)}</span></td>
      <td>${docs.map(d => `<span class="ca-doc">${esc(d)}</span>`).join(' ') || '—'}${c.grade ? `<small>${esc(c.grade)}</small>` : ''}</td>
      <td class="${o ? 'ca-changed-note' : 'ca-muted'}">${note}</td></tr>`;
  }).join('');
  const changes = Object.entries(over).map(([k, o]) => `${esc(CELL_LABEL[k] || k)} ${o.from.value == null || o.from.value === '' ? '빈칸' : cellValue(o.from)} → ${changedValue(o)}`);
  const notices = (s.sheet.notices || []).map(n => `<li>${esc(n)}</li>`).join('');
  return `<details class="ca-sheet" open><summary>원가 기준표${changes.length ? ` <span class="ca-sheet-changed">담당자 수정 ${changes.length}칸</span>` : ''}</summary>
    ${changes.length ? `<p class="ca-sheet-change-note" role="status">담당자가 문서 값을 고친 칸: ${changes.join(', ')}. 원가와 제안가는 고친 값으로 계산했습니다.</p>` : ''}
    ${notices ? `<ul class="ca-sheet-notices" role="alert">${notices}</ul>` : ''}
    <div class="ca-sheet-wrap"><table><thead><tr><th>칸</th><th>값</th><th>상태</th><th>출처</th><th>메모</th></tr></thead><tbody>${rows}</tbody></table></div>
  </details>`;
}

// ------------------------------------------------------------------ 확인할 점 (천천히 보여 주기)
// 누락값·오류·질문 줄은 재생할 때 더 오래 머물고, 다음 카드 위에 '확인할 점'으로 남는다 (담당자가 놓치지 않게)
/** 확인할 점: 주의(오류·기준선 경고) 줄과 누락값 질문. 다른 질문(가정값·할인율)은 카드 자체가 보여 주므로 넣지 않는다. */
export const isIssue = e => e?.kind === 'warn' || (e?.kind === 'ask' && e?.step === 'MISSING');
/** 진행 줄을 따라 내려갈지: 확인할 점이 한 번 나오면 그 줄이 밀려 올라가지 않게 멈춘다. */
export const followFeed = feed => !feed.some(isIssue);
export function renderIssues(events = []) {
  const list = events.filter(isIssue);
  if (!list.length) return '';
  return `<div class="ca-card ca-issues" role="status" aria-live="polite">
    <p class="ca-step-label">이번 단계에서 확인할 점 ${list.length}개</p>
    <ol>${list.map((e, i) => `<li data-kind="${esc(e.kind)}" style="--i:${i}"><b>${esc(STEP_TITLES[e.step] || e.step || '')}</b><span>${esc(e.message)}</span></li>`).join('')}</ol>
  </div>`;
}

// ------------------------------------------------------------------ 결과
export function renderMarket(m) {
  if (!m?.count || m.min == null) return '<p class="ca-desc">비교할 공개 가격이 없습니다.</p>';
  const lo = Math.min(m.min, m.candidate ?? m.min) * 0.9;
  const hi = Math.max(m.max, m.candidate ?? m.max) * 1.05;
  const pos = v => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)).toFixed(1)}%`;
  return `<div class="ca-market" aria-label="시장 가격 위치">
    <div class="ca-track"><span class="ca-range" style="left:${pos(m.min)};width:calc(${pos(m.max)} - ${pos(m.min)})"></span>
      <span class="ca-tick" style="left:${pos(m.min)}"><small>최저 ${usd(m.min)}</small></span>
      <span class="ca-tick ca-tick-mid" style="left:${pos(m.median)}"><small>중앙 ${usd(m.median)}</small></span>
      <span class="ca-tick" style="left:${pos(m.max)}"><small>최고 ${usd(m.max)}</small></span>
      ${m.candidate != null ? `<span class="ca-me" style="left:${pos(m.candidate)}"><b>제안가 ${usd(m.candidate)}</b></span>` : ''}
    </div>
    <p class="ca-desc">${esc(m.position)} · 공개가격 ${m.count}개 · 사업자 ${m.providers}곳 기준 (사업자별 대표값)</p>
  </div>`;
}

/** 판단 요약 한 줄의 색: bad(손실·불완전 원가·재검토) · warn(확인 필요). 서버 문장 형식에 맞춘다. */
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
const shownReason = f => Boolean(f?.reason) && f.reason !== '참고 확인';

/** 승인 판정 한 덩어리: 제안가와 같은 줄 오른쪽에 둔다. */
function verdictOf(s) {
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

/** 결과 머리 오른쪽 위: 승인 판정 한 줄 (제안가와 같은 높이). */
export function renderChecks(s) {
  const v = verdictOf(s);
  if (!v) return '';
  return `<div class="ca-checks" data-level="${v.tone}" aria-label="승인 검토 판정">
    <span class="ca-checks-k">승인 검토</span><b class="ca-verdict-word">${esc(v.ap.verdict)}</b>
    <span class="ca-checks-count">${v.fs.length ? `확인할 점 ${v.fs.length}개${v.tally ? ` · ${v.tally}` : ''}` : '확인할 점 없음'}</span>
  </div>`;
}

/** 확인할 점 표: 등급 · 내용(진행 사유) · 관련 단계. 숫자 줄 아래에 전체 폭으로 둔다. */
export function renderFindings(s) {
  const v = verdictOf(s);
  if (!v || (!v.fs.length && !v.note)) return '';
  const rows = v.fs.map(f => {
    const lv = levelOfFinding(f);
    return `<tr data-level="${lv}"><td><span class="ca-lv" data-level="${lv}">${esc(f.level)}</span></td>
      <td>${esc(f.message)}${shownReason(f) ? `<small>진행 사유: ${esc(f.reason)}</small>` : ''}</td>
      <td>${f.fix_step ? esc(STEP_TITLES[f.fix_step] || f.fix_step) : '—'}</td></tr>`;
  }).join('');
  return `<section class="ca-findings" aria-label="확인할 점">
    ${v.fs.length ? `<table><thead><tr><th scope="col">등급</th><th scope="col">확인할 점</th><th scope="col">관련 단계</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
    ${v.note ? `<p class="ca-checks-note">${esc(v.note)}</p>` : ''}
  </section>`;
}


// ------------------------------------------------------------------ 에이전트 검토 기록
// 단계 순서로 묶어 '한 줄 결론'과 펼쳐 보는 근거를 둔다. 에이전트가 한 일과 담당자가 확인·수정한 일을 나눠 적는다.
const STEP_LEVEL_LABEL = { high: '재검토', mid: '확인 필요', note: '참고' };

/** 담당자가 이 단계에서 한 일: 답변 · 가정값 수정(문서 값 → 고친 값) · 누락 칸 확인 · 승인 검토 진행 사유. */
export function humanActions(s, key) {
  const out = [];
  for (const e of s?.events || []) if (e.step === key && e.kind === 'answer' && e.message) out.push({ kind: 'answer', text: e.message });
  if (key === 'ASSUMPTIONS') {
    for (const [cell, o] of Object.entries(sheetOverrides(s))) {
      const from = o.from.value == null || o.from.value === '' ? '빈칸' : cellValue(o.from);
      out.push({ kind: 'edit', html: `${esc(CELL_LABEL[cell] || cell)} <s>${from}</s> → <b>${changedValue(o)}</b>` });
    }
  }
  if (key === 'MISSING') {
    for (const cell of Object.keys(s?.sheet_answers || {})) {
      if (s.sheet?.cells?.[cell] || CELL_LABEL[cell]) out.push({ kind: 'confirm', text: `${CELL_LABEL[cell] || cell} 확인` });
    }
  }
  if (key === 'REVIEW') {
    for (const f of s?.approval?.findings || []) if (shownReason(f)) out.push({ kind: 'reason', text: `${f.message} — 진행 사유: ${f.reason}` });
  }
  return out;
}

const HUMAN_LABEL = { answer: '답변', edit: '수정', confirm: '확인', reason: '진행 사유' };

export function renderReviewLog(s) {
  const board = (s?.board || []).filter(b => b.status !== 'PENDING');
  const summary = (s?.summary || []).map(l => { const t = summaryTone(l, s); return `<li${t ? ` data-tone="${t}"` : ''}>${esc(l)}</li>`; }).join('');
  if (!board.length && !summary) return '';
  const rows = board.map((b, i) => {
    const level = stepLevel(b, s) || '';
    const agent = [
      ...(b.key === 'REVIEW' ? [] : (b.details || []).filter(Boolean).map(t => ({ label: '근거', text: t }))),
      ...(s.events || []).filter(e => e.step === b.key && e.kind !== 'answer' && e.message).map(e => ({ label: KIND_LABEL[e.kind] || e.kind, text: e.message, warn: e.kind === 'warn' }))
    ];
    const people = humanActions(s, b.key);
    const edits = people.filter(p => p.kind === 'edit').length;
    const badges = [
      level ? `<span class="ca-log-level" data-level="${level}">${STEP_LEVEL_LABEL[level] || ''}</span>` : '',
      edits ? `<span class="ca-log-human" data-kind="edit">담당자 수정 ${edits}</span>` : '',
      people.length - edits ? `<span class="ca-log-human">담당자 확인 ${people.length - edits}</span>` : ''
    ].join('');
    const empty = !agent.length && !people.length;
    return `<li class="ca-log-step" data-level="${level}">
      <details${empty ? ' class="is-empty"' : ''}><summary>
        <span class="ca-log-no">${String(i + 1).padStart(2, '0')}</span>
        <span class="ca-log-title"><b>${esc(b.title || STEP_TITLES[b.key] || b.key)}</b><span>${esc(b.summary || (b.status === 'ERROR' ? '중단됨' : '완료'))}</span></span>
        <span class="ca-log-badges">${badges}</span>
      </summary>
      ${empty ? '' : `<div class="ca-log-body">
        ${agent.length ? `<div class="ca-log-col"><p class="ca-log-who">에이전트</p><ul>${agent.map(a => `<li${a.warn ? ' data-tone="warn"' : ''}><em>${esc(a.label)}</em><span>${esc(a.text)}</span></li>`).join('')}</ul></div>` : ''}
        ${people.length ? `<div class="ca-log-col" data-who="human"><p class="ca-log-who">담당자</p><ul>${people.map(p => `<li data-kind="${p.kind}"><em>${HUMAN_LABEL[p.kind]}</em><span>${p.html || esc(p.text)}</span></li>`).join('')}</ul></div>` : ''}
      </div>`}</details></li>`;
  }).join('');
  const edited = board.reduce((n, b) => n + humanActions(s, b.key).length, 0);
  return `<section class="ca-review-log" aria-labelledby="caReviewLogTitle">
    <div class="ca-log-head"><h4 id="caReviewLogTitle">에이전트 검토 기록</h4>
      <p>단계별 결론과 근거 · 에이전트가 정한 값과 담당자가 확인·수정한 값을 나눠 적었습니다.${edited ? ` 담당자 기록 ${edited}건.` : ''}</p></div>
    ${rows ? `<ol class="ca-log-steps">${rows}</ol>` : ''}
    ${summary ? `<details class="ca-summary"><summary>에이전트 판단 요약 <small>${(s.summary || []).length}줄</small></summary><ul class="ca-summary-list">${summary}</ul></details>` : ''}
  </section>`;
}

const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** 화면에 찍는 달러는 센트 단위로 먼저 반올림한다. 차이는 반올림한 값끼리 빼서, 찍힌 숫자끼리 항상 맞게 한다. */
const cents = v => (v == null ? null : Math.round(v * 100) / 100);
const wonOf = (v, fx) => (v == null || !fx ? null : Math.round(v * fx));
const won = n => (n == null ? '' : `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('ko-KR')}원`);
const signedUsd = d => (d == null ? '—' : `${d < 0 ? '−' : '+'}${usd(Math.abs(d))}`);
const signedWon = d => (d == null ? '' : `${d < 0 ? '−' : '+'}${Math.abs(d).toLocaleString('ko-KR')}원`);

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

/** 계약 기간별 가격과 원가 대비 차이 (원화 환산 포함). 원가 + 마진 = 제안가는 머리글 제안가 아래에 한 줄로 둔다. */
function renderPricing(s) {
  const f = priceFigures(s);
  const loss = f.rows.filter(t => t.diff != null && t.diff < 0);
  const termRows = f.rows.map(t => {
    const isLoss = t.diff != null && t.diff < 0;
    return `<tr${isLoss ? ' data-loss' : ''}><th scope="row">${esc(t.label)}</th>
      <td>${t.discount != null ? `${Math.round(t.discount * 100)}%` : '—'}</td>
      <td class="ca-num">${usd(t.usd)}${t.won != null ? `<em>${won(t.won)}</em>` : ''}</td>
      <td class="ca-num">${signedUsd(t.diff)}${isLoss ? '<small>원가 미달</small>' : ''}${t.diffWon != null ? `<em>${signedWon(t.diffWon)}</em>` : ''}</td></tr>`;
  }).join('');
  return `<h4>계약 기간별 가격</h4>
    ${loss.length ? `<p class="ca-loss-note" role="alert">${loss.map(t => `${esc(t.label)}가 원가보다 ${usd(Math.abs(t.diff))}${t.diffWon != null ? `(${won(Math.abs(t.diffWon))})` : ''} 낮습니다`).join(', ')}. 이 가격으로 팔면 GPU·시간마다 손실이 납니다.</p>` : ''}
    <table class="ca-terms"><thead><tr><th scope="col">구분</th><th scope="col">할인</th><th scope="col" class="ca-num">GPU·시간당 가격</th><th scope="col" class="ca-num">원가 대비</th></tr></thead>
      <tbody>${termRows}</tbody></table>`;
}

/** 환율 기준 한 줄: 값 · 근거 문서 · 외부 고시 대비. 근거 문구가 없으면 값만. */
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
function priceFormula(s) {
  const a = s.assumptions || {};
  const r = s.simulation || {};
  const rate = num(a.target_rate);
  const util = num(a.utilization) ?? num(r.appliedAssumptions?.utilization);
  const gpus = a.gpu_count ?? r.appliedAssumptions?.gpuCount;
  const markup = a.pricing_method === 'COST_MARKUP';
  const pct = v => `${Math.round(v * 1000) / 10}%`;
  const lines = [
    rate != null ? (markup ? `제안가 = 시간당 원가 × (1 + 원가 가산율 ${pct(rate)})` : `제안가 = 시간당 원가 ÷ (1 − 목표 이익률 ${pct(rate)})`) : '',
    `시간당 원가 = 연간 원가 ÷ (${gpus ? `GPU ${gpus}장` : 'GPU 수'} × 8,760시간 × ${util != null ? `가동률 ${pct(util)}` : '가동률'})`,
    '연간 원가 = 감가상각비 + 시설비 + 운영비'
  ].filter(Boolean);
  const fx = fxBasis(a);
  return `<dl class="ca-formula">
    <dt>산식</dt>${lines.map(l => `<dd>${esc(l)}</dd>`).join('')}
    ${fx ? `<dt>환율 기준</dt><dd><b>${esc(fx.value)}</b>${fx.source ? ` · ${esc(fx.source)}` : ''}${fx.ext ? `<small>${esc(fx.ext)}</small>` : ''}</dd>` : ''}
  </dl>`;
}

/** 결과 머리 숫자 줄의 한 칸: 이름 · 값 · 보조값. */
const figure = (k, v, sub, tone) => `<div${tone ? ` data-tone="${tone}"` : ''}><dt>${esc(k)}</dt><dd>${v}${sub ? `<small>${esc(sub)}</small>` : ''}</dd></div>`;

export function renderResult(s) {
  const a = s.assumptions || {};
  const r = s.simulation || {};
  const f = priceFigures(s);
  const gap = marketGap(s.market, num(r.candidatePrice));
  const util = num(a.utilization) ?? num(r.appliedAssumptions?.utilization);
  const basis = [a.model_name ? `${a.model_name}${a.gpu_count ? ` ${a.gpu_count}장` : ''}` : '', util != null ? `가동률 ${Math.round(util * 100)}%` : '',
  ].filter(Boolean).join(' · ');  // 환율은 아래 '환율 기준'에 출처와 함께 적는다
  return `<div class="ca-card ca-result">
    <header class="ca-result-head">
      <div class="ca-head-top">
        <div class="ca-price">
          <h3><span>GPU·시간당 제안가</span><strong>${usd(f.price)}</strong>${f.priceWon != null ? `<em>${won(f.priceWon)}</em>` : ''}</h3>
          ${basis ? `<p class="ca-price-basis">${esc(basis)} 기준</p>` : ''}
        </div>
        ${renderChecks(s)}
      </div>
      <dl class="ca-figures">
        ${figure('시간당 원가', usd(f.cost), won(f.costWon))}
        ${figure('마진', usd(f.margin), won(f.marginWon))}
        ${figure('매출 대비 마진율', f.marginRate != null ? `${f.marginRate}%` : '—', '')}
        ${figure('시장 공개가격 대비', gap ? gap.value : '—', gap ? gap.note : '비교할 공개 가격 없음', gap?.tone)}
      </dl>
      ${renderFindings(s)}
      ${priceFormula(s)}
    </header>
    ${renderPricing(s)}
    <h4>시장에서의 위치</h4>${renderMarket(s.market)}
    ${renderSheet(s)}
    ${renderReviewLog(s)}
    <div class="ca-actions ca-result-actions">
      ${s.report_ready && s.approval ? `<a class="ca-btn ca-btn-primary" href="${reportPdfUrl(s.id)}" target="_blank" rel="noopener">승인 보고서 PDF 저장</a>` : ''}
      ${s.report_ready ? `<a class="ca-btn ${s.approval ? 'ca-btn-ghost' : 'ca-btn-primary'}" href="${reportUrl(s.id)}" download>견적 근거서 엑셀 다운로드</a>` : ''}
      ${reportBasis(s) ? `<span class="ca-flow-sep" aria-hidden="true"></span>${nextStepButton()}` : ''}
      <button type="button" class="ca-btn ca-btn-text" data-ca-reset>${resetLabel(s)}</button>
    </div>
    ${reportBasis(s) ? renderNextStep() : ''}
  </div>`;
}

// 결과 다음 흐름: 청구서 분석(완료) → 제안가 × 수익성 분석 → 장기계약 시뮬레이션
// 산출물 버튼 바로 옆에 다음 단계 버튼을 두어 '저장 → 이어서 검토' 순서가 버튼 줄에서 보이게 하고, 아래 한 줄로 이어지는 흐름을 설명한다.
export const COST_FLOW = ['청구서 분석', '제안가 × 수익성 분석', '장기계약 시뮬레이션'];
const nextStepButton = () => `<button type="button" class="ca-btn ca-btn-next" data-ca-send>수익성 · 시뮬레이션 검토 <span aria-hidden="true">→</span></button>`;
export function renderNextStep() {
  const steps = COST_FLOW.map((name, i) => `<li${i === 0 ? ' class="is-done"' : i === 1 ? ' class="is-next" aria-current="step"' : ''}><b>${i === 0 ? '✓' : i + 1}</b>${esc(name)}</li>`).join('');
  return `<div class="ca-next" role="note" aria-label="다음 단계">
    <ol class="ca-flow" aria-label="검토 흐름">${steps}</ol>
    <p class="ca-desc">제안가를 기준으로 가동률별 손익 히트맵을 확인하고, 3·5년 계약가로 장기계약 시뮬레이션까지 바로 이어갈 수 있습니다. 시뮬레이션 화면은 사용 방법 안내부터 열립니다.</p>
  </div>`;
}

// ------------------------------------------------------------------ 확인된 내용 (오른쪽)
export function renderSummary(s) {
  const d = s.draft;
  const a = s.assumptions || {};
  const r = s.simulation;
  const items = (s.final_items?.length ? s.final_items : d?.cost_items || []);
  const rec = d?.reconciliation;
  const recText = !rec ? '—' : rec.matched === true ? '일치' : rec.matched === false ? '불일치' : '대조 불가';
  const row = (k, v) => `<div class="ca-kv"><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  const itemRows = items.map(it => row(ITEM_LABEL[it.item_type] || it.item_type,
    it.status === 'INCLUDED_IN_OTHER' ? `<span class="ca-muted">${esc(ITEM_LABEL[it.included_in] || '')}에 포함</span>`
      : it.status === 'NOT_INCLUDED' ? '<span class="ca-warn">제외</span>'
        : `${esc(money(it.amount, it.currency))}<small>/${it.period === 'ONE_TIME' ? '1회' : '년'}</small>`)).join('');
  return `<aside class="ca-card ca-side" aria-label="확인된 내용">
    <h4>확인된 내용</h4>
    ${!d?.reconciliation ? '<p class="ca-desc ca-side-empty">분석이 끝나면 청구서 대조 결과, 원가 항목, 가정값이 여기에 차례로 정리됩니다.</p>' : ''}
    ${d?.reconciliation ? `<dl class="ca-group"><p>${isDocs(s) ? '문서' : '청구서'}</p>
      ${row('분류', esc(MAPPER_LABEL[d.mapper] || d.mapper))}
      ${row('통화 · 기간', `${esc(d.currency || '확인 필요')} · ${d.period === 'YEAR' ? '연간' : '월'}`)}
      ${row('총액 대조', `<span class="${rec?.matched ? 'ca-ok' : 'ca-warn'}">${recText}</span>`)}
    </dl>` : ''}
    ${items.length ? `<dl class="ca-group"><p>원가 항목 (연 환산)</p>${itemRows}</dl>` : ''}
    ${a.confirmed ? `<dl class="ca-group"><p>가정값</p>
      ${row('GPU', `${esc(a.model_name || '')} · ${esc(a.gpu_count)}장`)}
      ${row('취득비', esc(money(a.acquisition_amount, a.acquisition_currency)))}
      ${row('가동률 · 마진', `${Math.round(a.utilization * 100)}% · ${Math.round(a.target_rate * 100)}%`)}
    </dl>` : ''}
    ${r && s.step !== 'DONE' ? `<dl class="ca-group"><p>결과</p>
      ${row('원가', usd(r.hourlyCost))}${row('제안가', `<b>${usd(r.candidatePrice)}</b>`)}
      ${s.market?.count ? row('시장', `<span title="${esc(s.market.position)}">${esc(shortSummary(s.market.position))}</span>`) : ''}
    </dl>` : ''}
    ${d?.llm ? `<details class="ca-llm"><summary>AI에 보낸 내용 보기</summary><p>${esc(d.llm.destination)} · ${d.llm.masked ? '금액·숫자·식별자 가림' : '가림 꺼짐'}</p><pre>${esc(d.llm.sent)}</pre></details>` : ''}
  </aside>`;
}

export function renderActivity(s) {
  const ev = s.events || [];
  if (!ev.length) return '';
  const last = ev[ev.length - 1];
  return `<details class="ca-activity"><summary><span>에이전트 활동 ${ev.length}건</span><span class="ca-last">${esc(KIND_LABEL[last.kind] || last.kind)} · ${esc(last.message)}</span></summary>
    <ol class="ca-timeline">${ev.map(e => `<li data-kind="${esc(e.kind)}"><b>${esc(KIND_LABEL[e.kind] || e.kind)}</b><span>${esc(e.message)}</span></li>`).join('')}</ol></details>`;
}

export function renderWorkspace(s, { busyLabel = '', models = [], live = null, enter = false, issues = [], openFlag = null } = {}) {
  const d = s.draft;
  const a = s.assumptions || {};
  const goalModel = models.find(m => String(m.id) === String(s.goal?.model_id))?.name;
  const chips = [
    a.model_name ? `${a.model_name} · ${a.gpu_count}장`
      : goalModel ? `${goalModel}${s.goal?.gpu_count ? ` · ${s.goal.gpu_count}장` : ''}` : 'GPU 미정',
    d ? MAPPER_LABEL[d.mapper] || d.mapper : null,
    (s.goal?.terms_years || []).length ? `${s.goal.terms_years.join('·')}년 계약가` : null
  ].filter(Boolean);
  const main = live ? renderLive(s, live)
    : busyLabel ? renderBusy(busyLabel)
    : s.question ? renderIssues(issues) + renderQuestion(s.question, s) + (s.question.step === 'MISSING' ? renderSheet(s) : '')
      : s.step === 'DONE' && s.simulation ? renderIssues(issues) + renderResult(s)
        : renderIssues(issues) + `<div class="ca-card"><h3>에이전트가 멈췄습니다</h3><p class="ca-desc">단계 표시줄에서 중단된 이유를 확인하고 ${isDocs(s) ? '새 문서로' : '새 청구서로'} 다시 시작하세요.</p><div class="ca-actions"><button type="button" class="ca-btn ca-btn-primary" data-ca-reset>${resetLabel(s)}</button></div></div>`;
  return `<section class="ca ca-run">
    <header class="ca-runhead"><div><p class="ca-eyebrow">원가 에이전트</p><h2>${esc(s.docs?.length ? `부서 문서 ${s.docs.length}개` : d?.file_name || '청구서 분석')}</h2>
      <div class="ca-chips">${chips.map(c => `<span>${esc(c)}</span>`).join('')}</div></div>
      <button type="button" class="ca-btn ca-btn-ghost" data-ca-reset>${resetLabel(s)}</button></header>
    ${renderStepper(s, openFlag)}
    <div class="ca-grid"><div class="ca-main${enter ? ' ca-enter' : ''}">${main}${live ? '' : renderActivity(s)}</div>${renderSummary(s)}</div>
  </section>`;
}

// ------------------------------------------------------------------ 계산기로 보내기
export function fillCalculator(form, session) {
  const draft = { cost_items: session.final_items || [], missing_items: [] };
  applyToForm(form, toCostForm(draft));
  const a = session.assumptions || {};
  const server = form.querySelector('[data-cost-row="server"]');
  const put = (el, v) => { if (el && v != null) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); } };
  if (server && a.acquisition_amount != null) {
    const f = k => server.querySelector(`[data-field="${k}"]`);
    put(f('state'), 'user'); put(f('amount'), a.acquisition_amount); put(f('currency'), a.acquisition_currency || 'USD');
    put(f('period'), 'once'); put(f('usefulLifeYears'), a.depreciation_years ?? ''); put(f('residualValueUsd'), 0);
  }
  const set = (id, v) => put(form.querySelector('#' + id), v);
  set('v02CostModel', a.model_id); set('v02Gpu', a.gpu_count); set('v02Util', a.utilization != null ? +(a.utilization * 100).toFixed(4) : null);
  set('v02Margin', a.target_rate != null ? +(a.target_rate * 100).toFixed(4) : null); set('v02CostFx', a.fx_krw_per_usd);
  return markMissing(form, draft).length;
}

/** 질문 카드에서 답 읽기. 선택 버튼이 있으면 눌린 것, 입력칸은 보이는 것만. */
export function readAnswer(card, choice) {
  const values = {};
  if (card.classList.contains('ca-review')) {  // 승인 검토 카드: 숨은 값·고른 칩·보이는 글만
    card.querySelectorAll('[data-rv]').forEach(el => {
      if (el.type === 'radio' && !el.checked) return;
      if (el.hidden || el.value === '') return;
      values[el.name] = el.value;
    });
    return { question_id: card.dataset.qid, choice: choice ?? null, values };
  }
  card.querySelectorAll('.ca-field').forEach(label => {
    if (label.hidden) return;
    const el = label.querySelector('input,select');
    if (el && el.value !== '') values[el.name] = el.type === 'number' ? Number(el.value) : el.value;
  });
  return { question_id: card.dataset.qid, choice: choice ?? null, values };
}

// 조건부 입력칸: 'amount:네트워크'처럼 접두사가 있으면 같은 그룹의 'choice:'/'finding:' 칸을,
// 선택지 버튼이 있으면 그 선택을, 아니면 show_for 값을 선택지로 가진 select 칸을 따른다.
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

function syncShowFor(card) {
  const chosen = card.querySelector('.ca-opt[aria-pressed="true"]')?.dataset.choice;
  const labels = [...card.querySelectorAll('.ca-field')];
  const fields = labels.map(label => {
    const el = label.querySelector('input,select');
    return { name: el?.name || '', type: el?.tagName === 'SELECT' ? 'select' : 'text', value: el?.value,
      options: el?.tagName === 'SELECT' ? [...el.options].map(o => ({ value: o.value })) : [],
      show_for: label.dataset.showFor ? label.dataset.showFor.split(',') : [] };
  });
  const hidden = new Set(hiddenFields(fields, {}, card.querySelector('.ca-opt') ? chosen : undefined));
  labels.forEach((label, i) => { label.hidden = hidden.has(fields[i].name); });
}

// ------------------------------------------------------------------ 마운트
let disposeMount = () => {};
let activeMount = 0;
let session = null;   // 탭을 오가도 진행 중인 세션을 유지한다

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const EVENT_DELAY = { think: 650, tool: 750, ask: 1200, answer: 350, result: 600, warn: 1800 };
/** 한 줄을 보여 주고 다음 줄까지 기다릴 시간. 누락·오류(주의)와 질문은 읽을 시간을 더 준다. */
export const eventDelay = ev => EVENT_DELAY[ev?.kind] || 500;
export const fileLabel = files => files.length > 1 ? `${files[0].name} 외 ${files.length - 1}개` : files[0]?.name || '';
export function fmtElapsed(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초`;
}
// 다른 탭으로 옮겼으면 화면을 덮어쓰지 않는다 (#cost 가 에이전트 탭)
const onAgentTab = () => location.hash.startsWith('#cost') && !location.hash.split('/')[1];

/** 단계 표시줄을 다시 그리지 않고 상태만 바꿔 전환 애니메이션이 보이게 한다. */
function updateStepper(root, s, open = null) {
  const prog = root.querySelector('.ca-progress');
  if (!prog) return;
  const p = progressOf(s);
  const bar = prog.querySelector('.ca-bar i');
  if (bar) bar.style.width = `${p.pct}%`;
  prog.querySelector('.ca-bar')?.setAttribute('aria-valuenow', String(p.pct));
  prog.toggleAttribute('data-finished', p.finished);
  const pct = prog.querySelector('.ca-pct');
  if (pct) pct.textContent = p.finished ? `${p.done}/${p.total} 단계` : `${p.done}/${p.total} 단계 · ${p.pct}%`;
  const head = prog.querySelector('.ca-head');
  if (head) head.innerHTML = stepHead(p, s);
  prog.querySelectorAll('.ca-steps > li').forEach((li, i) => {
    const b = s.board[i];
    if (!b) return;
    if (li.dataset.status !== b.status && ['DONE', 'WARNING', 'ERROR'].includes(b.status)) {
      li.classList.remove('ca-pop'); void li.offsetWidth; li.classList.add('ca-pop');
    }
    li.dataset.status = b.status;
    if (b.key === s.step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    const sum = li.querySelector('.ca-step-sum');
    sum.textContent = shortSummary(b.summary) || STATUS_LABEL[b.status] || '';
    sum.title = b.summary || '';
    li.dataset.level = stepLevel(b, s) || '';
    const slot = li.querySelector('.ca-flag-slot');
    if (slot) slot.innerHTML = flagButton(b, s, open);
  });
  const panel = prog.querySelector('.ca-flag-panel-slot');
  if (panel) panel.innerHTML = renderFlagPanel(s, open);
  // 좁은 화면에서는 단계 줄이 가로로 스크롤되므로 현재 단계를 가운데로 옮긴다
  const steps = prog.querySelector('.ca-steps');
  const cur = steps?.querySelector('[aria-current="step"]');
  if (steps && cur && steps.scrollWidth > steps.clientWidth) {
    steps.scrollTo({ left: cur.offsetLeft - (steps.clientWidth - cur.offsetWidth) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
}

export function mountAgentWorkspace({ host, models = [], onReviewSensitivity, onResult, onInvalidate, fetchImpl = fetch }) {
  disposeMount();
  const mountId = ++activeMount;
  const isCurrent = () => mountId === activeMount;
  let files = [];
  let issues = [];      // 마지막 응답에서 나온 주의·질문 줄 (다음 카드 위에 남김)
  let openFlag = null;  // 단계 표시줄에서 사유를 펼친 단계
  let hintTimer = null;
  let playback = null;
  let run = 0;          // 새 청구서로 전환하면 이전 요청의 응답을 무시한다
  // 에이전트가 실제로 일한 시간 (담당자가 답을 고르는 시간은 빼고 센다)
  let workMs = 0, busySince = null, clock = null;
  const elapsedNow = () => workMs + (busySince ? Date.now() - busySince : 0);
  const paintElapsed = () => {
    const el = host.querySelector('[data-ca-elapsed]');
    if (!el) return;
    const ms = elapsedNow();
    el.textContent = ms < 500 && !busySince ? '' : `${busySince ? '작업' : '에이전트 작업'} ${fmtElapsed(ms)}`;
    el.toggleAttribute('data-live', !!busySince);
  };
  const busyStart = () => {
    if (busySince) return;
    busySince = Date.now();
    if (!clock) clock = setInterval(() => { if (!isCurrent()) busyEnd(); else if (onAgentTab()) paintElapsed(); }, 1000);
  };
  const busyEnd = () => {
    if (busySince) workMs += Date.now() - busySince;
    busySince = null;
    if (clock) clearInterval(clock);
    clock = null;
    paintElapsed();
  };
  const stopHints = () => { if (hintTimer) clearInterval(hintTimer); hintTimer = null; };
  disposeMount = () => { run++; playback?.stop(); stopHints(); busyEnd(); };
  const draw = (opts = {}) => {
    stopHints();
    host.innerHTML = session ? renderWorkspace(session, { ...opts, models, issues, openFlag }) : renderStart(models);
    paintElapsed();
    const card = host.querySelector('.ca-question');
    if (card?.classList.contains('ca-review')) {  // 승인 검토 카드: 칩·글 입력에 따라 남은 수·완료 버튼을 맞춘다
      syncReview(card);
      card.addEventListener('change', () => syncReview(card));
      card.addEventListener('input', () => syncReview(card));
    } else if (card) {
      syncShowFor(card);
      card.addEventListener('change', () => syncShowFor(card));  // select를 바꾸면 조건부 입력칸을 다시 맞춘다
    }
    if (!session) wireStart();
  };

  /** 서버 응답을 기다리는 동안: 현재 단계를 진행 중으로 두고 작업 문구를 순환한다. */
  function showWaiting(base) {
    playback?.stop(); playback = null;
    const hints = WAIT_HINTS[base.step] || ['처리하는 중'];
    const live = { ...base, question: null, board: base.board.map(b => (b.key === base.step ? { ...b, status: 'RUNNING' } : b)) };
    busyStart();
    host.innerHTML = renderWorkspace(live, { models, live: { feed: [], waiting: true, hint: hints[0] } });
    paintElapsed();
    let i = 0;
    stopHints();
    if (reducedMotion()) return;
    hintTimer = setInterval(() => {
      const el = host.querySelector('.ca-live-hint');
      if (!isCurrent() || !host.isConnected || !el || !onAgentTab()) return stopHints();
      i = (i + 1) % hints.length;
      el.classList.remove('ca-live-in'); void el.offsetWidth; el.classList.add('ca-live-in');
      el.textContent = hints[i];
    }, 1800);
  }

  /** 처리 내역을 순서대로 표시한 뒤 5초간 유지한다. */
  function replay(prev, next, requestId) {
    if (requestId !== run || !isCurrent()) return;
    stopHints(); busyEnd(); playback?.stop();
    session = next;
    // 화면 이동 또는 처리 내역 재생 여부와 관계없이 완료 결과를 견적에 전달한다.
    if (next.step === 'DONE' && next.simulation) onResult?.(next.simulation, reportBasis(next));
    if (!onAgentTab()) return;
    const events = (next.events || []).slice(prev?.events?.length || 0);
    issues = events.filter(isIssue);
    if (!events.length) { draw({enter:true}); return; }
    let board = (prev?.board || pendingSession('', {}).board).map(b => ({...b}));
    const first = {...next, board:boardAt(board,next,events[0]), step:events[0].step, question:null};
    host.innerHTML = renderWorkspace(first,{models,live:{feed:[],completed:true}});
    paintElapsed();
    const valid = () => requestId === run && isCurrent() && host.isConnected && onAgentTab();
    let readingStarted = false;
    const shown = [];
    playback = createProgressPlayback({events, immediate:reducedMotion(),
      delayFor:eventDelay,
      active:()=>{if (!valid()) {playback?.stop();return false;}return !document.hidden;},
      onEvent:ev=>{
        shown.push(ev);
        board = boardAt(board,next,ev);
        updateStepper(host,{...next,board,step:ev.step,question:null});
        const heading = host.querySelector('.ca-live h3');
        if (heading) heading.textContent = board.find(b=>b.key===ev.step)?.title || '';
        const list = host.querySelector('.ca-live-feed');
        if (list) {
          list.querySelector('[aria-current]')?.removeAttribute('aria-current');
          list.insertAdjacentHTML('beforeend',`<li data-kind="${esc(ev.kind)}" class="ca-live-in${isIssue(ev) ? ' ca-live-issue' : ''}" aria-current="true"><i aria-hidden="true">${esc(KIND_ICON[ev.kind] || '·')}</i><b>${esc(KIND_LABEL[ev.kind] || ev.kind)}</b><span>${esc(ev.message)}</span></li>`);
          if (followFeed(shown.slice(0, -1))) {  // 확인할 점이 나오면 그 줄을 맨 위에 두고 더 내리지 않는다
            const li = list.lastElementChild;
            list.scrollTop = isIssue(ev) && li ? li.offsetTop - list.offsetTop : list.scrollHeight;
          }
        }
      },
      onState:({paused,phase,seconds})=>{
        const status=host.querySelector('[data-ca-playback-status]');
        const text=paused?'일시정지됨':phase==='reading'?`${seconds}초 후 다음 단계로 이동`:'처리 내역 표시 중';
        if(status && status.textContent!==text)status.textContent=text;
        const button=host.querySelector('[data-ca-playback-pause]');
        if(button){button.textContent=paused?'계속':'일시정지';button.setAttribute('aria-pressed',String(paused));}
        host.querySelector('.ca-live')?.classList.toggle('ca-playback-paused',paused);
        if(phase==='reading' && !readingStarted){readingStarted=true;updateStepper(host,next);}
      },
      onComplete:()=>{
        if(!valid())return;
        playback=null;draw({enter:true});
        const heading=host.querySelector('.ca-main h3');
        heading?.setAttribute('tabindex','-1');heading?.focus({preventScroll:true});
      }
    });
  }

  function wireStart() {
    const drop = host.querySelector('[data-ca-drop]');
    const input = host.querySelector('[data-ca-file]');
    const start = host.querySelector('[data-ca-start]');
    const pick = list => {
      const picked = [...(list || [])];
      if (!picked.length) return;
      const problem = checkUpload(picked);
      const err = host.querySelector('[data-ca-error]');
      if (err) err.textContent = problem || '';
      if (problem) { files = []; start.disabled = true; drop.classList.remove('has-file'); host.querySelector('[data-ca-filename]').textContent = ''; return; }
      files = picked;
      host.querySelector('[data-ca-filename]').textContent = `선택됨 · ${fileLabel(files)}`;
      drop.classList.add('has-file');
      start.disabled = false;
      host.querySelector('.ca-start-footer > span').textContent = files.length > 1
        ? `문서 ${files.length}개를 원가 기준표로 합쳐 분석할 준비가 되었습니다.` : '등록한 청구서를 분석할 준비가 되었습니다.';
    };
    drop.addEventListener('keydown', e => {
      if (e.target !== drop || !['Enter', ' '].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation(); input.click();
    });
    input.addEventListener('change', e => pick(e.target.files));
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('is-over'); }));
    drop.addEventListener('drop', e => pick(e.dataTransfer?.files));
    start.addEventListener('click', async () => {
      if (!files.length) return;
      const goal = { model_id: null, gpu_count: null };  // GPU 모델·수는 분석 중 질문이나 결과 화면의 직접 입력으로 정한다
      const requestId = ++run;
      onInvalidate?.();
      workMs = 0;
      const placeholder = pendingSession(fileLabel(files), goal);
      showWaiting(placeholder);
      host.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
      try {
        const onProgress = job => {  // 서버가 알려 주는 실제 진행률로 대기 문구를 바꾼다 (순환 문구는 멈춘다)
          if (requestId !== run || !isCurrent()) return;
          stopHints();
          const el = host.querySelector('.ca-live-hint');
          if (el) el.textContent = jobProgressText(job);
        };
        const next = await startSession(files.length === 1 ? files[0] : files, { modelId: goal.model_id, gpuCount: goal.gpu_count }, fetchImpl,
          { onProgress, cancelled: () => requestId !== run || !isCurrent() });
        await replay(placeholder, next, requestId);
      } catch (ex) {
        if (requestId !== run || !isCurrent()) return;
        busyEnd();
        session = null;
        if (!onAgentTab()) return;
        draw();
        const err = host.querySelector('[data-ca-error]');
        if (err) err.textContent = ex.message;
      }
    });
  }

  async function submit(card, choice, back = false) {
    const answer = back ? { question_id: card.dataset.qid, choice, values: {} } : readAnswer(card, choice);
    const prev = session;
    const requestId = ++run;
    showWaiting(prev);
    try {
      const next = await sendAnswer(prev.id, answer, fetchImpl);
      await replay(prev, next, requestId);
    } catch (ex) {
      if (requestId !== run || !isCurrent()) return;
      busyEnd();
      session = prev;
      if (!onAgentTab()) return;
      draw();
      const box = host.querySelector('.ca-question .ca-error');
      if (box) box.textContent = ex.message;
    }
  }

  host.onclick = async e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-ca-reset')) { onInvalidate?.(); playback?.stop(); playback=null; run++; busyEnd(); workMs = 0; session = null; files = []; issues = []; openFlag = null; draw(); return; }
    if (btn.hasAttribute('data-ca-flag') && session) {
      openFlag = openFlag === btn.dataset.caFlag ? null : btn.dataset.caFlag;
      const shown = playback ? null : session;  // 재생 중에는 표시줄이 재생 상태를 그리므로 끝난 뒤에 반영한다
      if (shown) updateStepper(host, shown, openFlag);
      host.querySelector(`.ca-step-flag[data-ca-flag="${CSS.escape(openFlag || btn.dataset.caFlag)}"]`)?.focus();
      return;
    }
    if (btn.hasAttribute('data-ca-playback-next')) { playback?.next(); return; }
    if (btn.hasAttribute('data-ca-playback-pause')) { playback?.toggle(); return; }
    if (btn.hasAttribute('data-ca-send') && session) {
      const basis = reportBasis(session);
      if (basis) onReviewSensitivity?.(basis);
      return;
    }
    const card = btn.closest('.ca-question');
    if (!card || !session) return;
    if (btn.hasAttribute('data-rv-set') || btn.hasAttribute('data-rv-toggle')) {
      const name = btn.dataset.rvSet || btn.dataset.rvToggle;
      const input = [...card.querySelectorAll('input[type="hidden"][data-rv]')].find(el => el.name === name);
      if (input) {
        if (btn.dataset.rvSet) input.value = btn.dataset.value;
        else { input.value = input.value === 'fix' ? 'ack' : 'fix'; btn.setAttribute('aria-pressed', String(input.value === 'fix')); }
      }
      syncReview(card);
      return;
    }
    if (btn.classList.contains('ca-opt')) {
      card.querySelectorAll('.ca-opt').forEach(b => { const on = b === btn; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); });
      syncShowFor(card);
      return;
    }
    if (btn.hasAttribute('data-back')) {  // 이전 단계로: 입력값 검사 없이 돌아간다 (서버가 넣었던 값을 채워 다시 묻는다)
      await submit(card, BACK, true);
      return;
    }
    if (btn.hasAttribute('data-submit')) {
      await submit(card, btn.dataset.choice || card.querySelector('.ca-opt[aria-pressed="true"]')?.dataset.choice);
    }
  };
  host.onchange = e => {
    if (e.target.name !== 'acquisition_currency') return;
    const amount = e.target.closest('.ca-question')?.querySelector('[name="acquisition_amount"]');
    if (amount) amount.placeholder = fieldPlaceholder({name:'acquisition_amount'}, e.target.value);
  };
  host.onkeydown = e => {
    if (e.key !== 'Enter' || e.target.tagName === 'BUTTON') return;
    if (e.target.closest('.ca-start-card')) { e.preventDefault(); return; }
    const card = e.target.closest('.ca-question');
    if (!card) return;
    e.preventDefault();
    card.querySelector('.ca-actions [data-submit]:not([data-choice])')?.click();
  };
  draw();
}
