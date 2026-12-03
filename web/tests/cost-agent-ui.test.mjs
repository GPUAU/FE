import assert from 'node:assert/strict';
import { test } from 'node:test';
import { progressOf, money, startSession, sendAnswer, pendingSession, boardAt, fmtElapsed,
  hiddenFields, stepLevel, checkUpload, fileLabel, eventDelay, isIssue, followFeed,
  reviewRemaining, reviewSubmit, backTarget, JOB_POLL_MS, jobProgressText } from '../src/lib/invoice.js';
import { errorMessage } from '../src/lib/bill-import.js';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createServer } from 'vite';

const board = [
  { key: 'ANALYZE', title: '청구서 분석', status: 'DONE', summary: '총액 대조 일치', details: [] },
  { key: 'MISSING', title: '누락 확인', status: 'WAITING', summary: "'운영·유지보수' 확인 대기", details: [] },
  { key: 'ASSUMPTIONS', title: '가정값 확인', status: 'PENDING', summary: '', details: [] },
  { key: 'SIMULATE', title: '원가 계산', status: 'PENDING', summary: '', details: [] },
  { key: 'MARKET', title: '시장 비교', status: 'PENDING', summary: '', details: [] },
  { key: 'TERMS', title: '기간별 가격', status: 'PENDING', summary: '', details: [] },
  { key: 'REPORT', title: '견적 근거서', status: 'PENDING', summary: '', details: [] }
];
const question = {
  id: 'q1', step: 'MISSING', title: "'운영·유지보수' 비용이 청구서에 없어요", text: '다른 계약인지 알려 주세요',
  options: [{ value: 'amount', label: '별도 계약 금액 입력', description: '' }, { value: 'exclude', label: '이번엔 제외', description: '' }],
  fields: [{ name: 'amount', label: '금액', type: 'number', required: true, value: null, hint: '', options: [], show_for: ['amount'] }],
  submit_label: '확인'
};
const session = {
  id: 's1', step: 'MISSING', board, question, goal: { model_id: '29', gpu_count: 32, terms_years: [3, 5] }, events: [{ kind: 'think', message: '총액 확인' }],
  draft: { file_name: 'c.xlsx', mapper: 'llm', currency: 'KRW', period: 'MONTH', reconciliation: { matched: true },
    cost_items: [{ item_type: 'RENT', status: 'USER_INPUT', amount: 108000000, currency: 'KRW', period: 'YEAR' },
      { item_type: 'RACK_FACILITY', status: 'INCLUDED_IN_OTHER', included_in: 'RENT' }],
    llm: { destination: 'OpenAI', masked: true, sent: '#NUM <x>' } },
  assumptions: {}, final_items: []
};

test('progress counts finished steps and finds the current step', () => {
  const p = progressOf(session);
  assert.equal(p.done, 1); assert.equal(p.total, 7); assert.equal(p.pct, 14); assert.equal(p.current.key, 'MISSING');
  assert.equal(progressOf({ ...session, step: 'DONE', board: board.map(b => ({ ...b, status: 'DONE' })) }).pct, 100);
});

test('money formatting for KRW and USD', () => {
  assert.equal(money(108000000, 'KRW'), '1.08억 원');
  assert.equal(money(36000000, 'KRW'), '3,600만 원');
  assert.equal(money(216000, 'USD'), '$216,000');
});

test('API calls go through the /agent proxy and surface errors', async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push([url, init.method]); return { ok: true, status: 200, json: async () => ({ id: 's1' }) }; };
  await startSession(new File(['x'], 'c.xlsx'), { modelId: '29', gpuCount: 32 }, ok);
  await sendAnswer('s1', { question_id: 'q1' }, ok);
  assert.deepEqual(calls, [['/agent/v1/agent/jobs', 'POST'], ['/agent/v1/agent/sessions/s1/answer', 'POST']]);  // 시작은 백그라운드 작업으로
  const down = async () => ({ ok: false, status: 502, json: async () => { throw new Error('x'); } });
  await assert.rejects(sendAnswer('s1', {}, down), /연결할 수 없어요/);
});

test('pending session starts with analysis running and others waiting', () => {
  const p = pendingSession('c.xlsx', { model_id: '29' });
  assert.equal(p.board.length, 8);   // 승인 검토 단계 포함
  assert.deepEqual(p.board.map(b => b.status), ['RUNNING', 'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING']);
  assert.equal(p.draft.file_name, 'c.xlsx');
});

test('replay board fills steps in order as events arrive', () => {
  const next = { board: board.map((b, i) => ({ ...b, status: i < 3 ? 'DONE' : i === 3 ? 'WAITING' : 'PENDING', summary: i < 3 ? `s${i}` : '' })) };
  const start = pendingSession('c.xlsx', {}).board;
  const b1 = boardAt(start, next, { step: 'MISSING', kind: 'think' });
  assert.equal(b1[0].status, 'DONE'); assert.equal(b1[1].status, 'RUNNING'); assert.equal(b1[2].status, 'PENDING');
  const b2 = boardAt(b1, next, { step: 'SIMULATE', kind: 'tool' });
  assert.deepEqual(b2.slice(0, 4).map(b => b.status), ['DONE', 'DONE', 'DONE', 'RUNNING']);
  assert.equal(b2[2].summary, 's2');
});

test('elapsed agent time is formatted in seconds and minutes', () => {
  assert.equal(fmtElapsed(12400), '12초');
  assert.equal(fmtElapsed(65000), '1분 05초');
});

test('pending board includes the approval review step between terms and report', () => {
  const keys = pendingSession('a.xlsx', {}).board.map(b => b.key);
  assert.deepEqual(keys.slice(-3), ['TERMS', 'REVIEW', 'REPORT']);
  assert.equal(pendingSession('a.xlsx', {}).board.find(b => b.key === 'REVIEW').title, '승인 검토');
});

test('grouped card: prefixed fields follow their own choice select', () => {
  const fields = [
    { name: 'choice:네트워크', type: 'select', value: 'amount', options: [{ value: 'amount' }, { value: 'included' }] },
    { name: 'amount:네트워크', show_for: ['amount'] },
    { name: 'parent:네트워크', show_for: ['included'] },
    { name: 'finding:ODD_MIX', type: 'select', value: 'proceed', options: [{ value: 'fix' }, { value: 'proceed' }] },
    { name: 'reason:ODD_MIX', show_for: ['proceed'] },
  ];
  assert.deepEqual(hiddenFields(fields, { 'choice:네트워크': 'included', 'finding:ODD_MIX': 'fix' }),
    ['amount:네트워크', 'reason:ODD_MIX']);
  assert.deepEqual(hiddenFields(fields, {}), ['parent:네트워크']);
});

test('fields-only card: a field shows for the select whose options it names (interest rate)', () => {
  const fields = [
    { name: 'interest_rate_type', type: 'select', value: 'NOT_APPLIED', options: [{ value: 'NOT_APPLIED' }, { value: 'ASSUMED' }, { value: 'ACTUAL_LOAN' }] },
    { name: 'annual_interest_rate', show_for: ['ASSUMED', 'ACTUAL_LOAN'] },
  ];
  assert.deepEqual(hiddenFields(fields, {}), ['annual_interest_rate']);
  assert.deepEqual(hiddenFields(fields, { interest_rate_type: 'ASSUMED' }), []);
});

test('option-button card keeps the old behaviour', () => {
  const fields = [{ name: 'amount', show_for: ['amount'] }, { name: 'parent', show_for: ['included'] }];
  assert.deepEqual(hiddenFields(fields, {}, 'amount'), ['parent']);
});

const reviewed = (() => {
  const steps = ['ANALYZE', 'MISSING', 'ASSUMPTIONS', 'SIMULATE', 'MARKET', 'TERMS', 'REVIEW', 'REPORT'];
  const st = { ASSUMPTIONS: 'WARNING', MARKET: 'WARNING', TERMS: 'WARNING', REVIEW: 'WARNING' };
  const sum = { MARKET: '시장 최저가보다 낮음 · 유지', TERMS: '3년 $1.48 · 5년 $1.31', REVIEW: '판정: 재검토' };
  const det = { ASSUMPTIONS: ['월 전력 사용량 ÷ GPU 수가 250kWh예요.'],
    TERMS: ['5년 가격이 원가($1.40)보다 낮습니다'] };
  return {
    ...session, id: 's2', step: 'DONE', question: null, report_ready: true,
    board: steps.map(k => ({ key: k, title: k, status: st[k] || 'DONE', summary: sum[k] || '', details: det[k] || [] })),
    simulation: { hourlyCost: '1.40', candidatePrice: '1.74' }, assumptions: { target_rate: 0.2 },
    market: { count: 5, min: 1.9, median: 2.5, max: 4, providers: 5, position: '시장 최저가보다 낮음' },
    terms: [{ years: 3, discount_rate: 0.15, price: 1.48 }, { years: 5, discount_rate: 0.25, price: 1.31 }],
    summary: ['3년 계약가 $1.480 (할인 15%).', '5년 계약가 $1.310 (할인 25%).', '승인 검토 판정: 재검토.', '자동 검증 7/7 통과.',
      '시장 공개가격 5개 기준 시장 최저가보다 낮음 (중앙값 $2.50).'],
    approval: { verdict: '재검토', reasons: [], findings: [
      { code: 'PRICE_BELOW_COST', level: '재검토', message: '5년가: 원가 $1.40보다 낮아 손실이에요', fix_step: 'TERMS', reason: '' },
      { code: 'MARKET_OUT_KEPT', level: '조건부', message: '제안가 $1.74가 시장 범위 밖이에요', fix_step: 'MARKET', reason: '전략 가격' },
      { code: 'ODD_MIX', level: '조건부', message: '원가 중 공간 비중 5%가 업계 기준 34%와 크게 달라요', fix_step: 'ASSUMPTIONS', reason: '' }] }
  };
})();

test('warning steps get a level from approval findings: loss is red, kept choice amber, unrelated note grey', () => {
  const lv = k => stepLevel(reviewed.board.find(b => b.key === k), reviewed);
  assert.equal(lv('TERMS'), 'high');
  assert.equal(lv('MARKET'), 'mid');
  assert.equal(lv('ASSUMPTIONS'), 'mid');      // ODD_MIX(조건부)이 가정값 단계로 이어진다
  assert.equal(lv('SIMULATE'), null);          // 금리는 원가에 넣지 않으므로 원가 계산 단계 경고가 없다
  assert.equal(lv('REVIEW'), 'high');
  assert.equal(lv('ANALYZE'), null);
  const before = { ...reviewed, approval: null };
  assert.equal(stepLevel(before.board.find(b => b.key === 'TERMS'), before), 'high');
  assert.equal(stepLevel(before.board.find(b => b.key === 'ASSUMPTIONS'), before), 'mid');
  const noFinding = { ...reviewed, approval: { ...reviewed.approval, findings: [] } };
  assert.equal(stepLevel(noFinding.board.find(b => b.key === 'ASSUMPTIONS'), noFinding), 'note');
});

test('upload sends multiple files as files[]', async () => {
  let sent = null;
  const ok = async (url, init) => { sent = init.body; return { ok: true, json: async () => ({ id: 's' }) }; };
  await startSession([new File(['a'], '01.pdf'), new File(['b'], '03.pdf')], {}, ok);
  assert.deepEqual(sent.getAll('files').map(f => f.name), ['01.pdf', '03.pdf']);
  assert.equal(sent.get('file'), null);
  await startSession([new File(['a'], 'c.xlsx')], {}, ok);  // 하나면 예전처럼 file
  assert.equal(sent.get('file').name, 'c.xlsx');
  assert.equal(fileLabel([{ name: 'a.pdf' }, { name: 'b.pdf' }, { name: 'c.pdf' }]), 'a.pdf 외 2개');
});

test('warnings and questions are held longer than routine lines', () => {
  assert.ok(eventDelay({ kind: 'warn' }) >= 1500 && eventDelay({ kind: 'warn' }) > 2 * eventDelay({ kind: 'answer' }));
  assert.ok(eventDelay({ kind: 'ask' }) > eventDelay({ kind: 'think' }));
});

test('only warnings and missing-value questions count as issues', () => {
  assert.equal(isIssue({ kind: 'warn', step: 'ANALYZE' }), true);
  assert.equal(isIssue({ kind: 'ask', step: 'MISSING' }), true);
  assert.equal(isIssue({ kind: 'ask', step: 'ASSUMPTIONS' }), false);
  assert.equal(isIssue({ kind: 'ask', step: 'TERMS', message: '할인율' }), false);
});

test('live feed stops following once an issue line is shown', () => {
  assert.equal(followFeed([{ kind: 'think' }, { kind: 'result' }]), true);
  assert.equal(followFeed([{ kind: 'warn', step: 'ANALYZE' }, { kind: 'result' }]), false);
});

// ---------------------------------------------------------------- 사용자가 이해할 수 있는 오류 문구
test('server message in BE format is shown as is', () => {
  assert.equal(errorMessage(403, { isSuccess: false, code: 'FORBIDDEN', message: '권한이 없습니다.' }), '권한이 없습니다.');
  assert.equal(errorMessage(422, { detail: '선택지에서 골라 주세요.' }), '선택지에서 골라 주세요.');  // 예전 형식
  assert.equal(errorMessage(422, { detail: { message: '오류를 먼저 고쳐야 계산할 수 있습니다.' } }), '오류를 먼저 고쳐야 계산할 수 있습니다.');
});

test('proxy errors without JSON get a friendly message, never a bare status code', () => {
  const m413 = errorMessage(413, null);
  assert.ok(m413.includes('파일이 너무 커요') && m413.includes('20MB') && !m413.includes('413'));
  assert.equal(errorMessage(401, null), '로그인이 필요합니다. 다시 로그인해 주세요.');
  assert.equal(errorMessage(403, null), '권한이 없습니다.');
  assert.ok(errorMessage(404, null).includes('찾을 수 없'));
  assert.ok(errorMessage(504, null).includes('잠시 후'));
  assert.ok(errorMessage(500, null).includes('일시적인 오류'));
  assert.ok(!/\(\d{3}\)/.test(errorMessage(418, null)));
});

test('API call turns a proxy 413 page into the friendly message', async () => {
  const html413 = async () => ({ ok: false, status: 413, json: async () => { throw new Error('html'); } });
  await assert.rejects(startSession(new File(['x'], 'a.pdf'), {}, html413), /파일이 너무 커요/);
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(sendAnswer('s', {}, offline), /서버에 연결할 수 없어요/);
});

test('upload is checked before sending: per-file size, total size, file count', () => {
  const mb = n => ({ name: `f${n}.pdf`, size: n * 1024 * 1024 });
  assert.equal(checkUpload([mb(1), mb(2)]), null);
  assert.ok(checkUpload([{ name: '큰파일.pdf', size: 6 * 1024 * 1024 }]).includes("'큰파일.pdf' 파일이 너무 커요"));
  assert.ok(checkUpload([mb(5), mb(5), mb(5), mb(5), mb(4)]).includes('합쳐 최대 20MB'));
  assert.ok(checkUpload(Array.from({ length: 21 }, () => mb(0.1))).includes('최대 20개'));
  assert.ok(checkUpload([{ name: 'a.hwp', size: 10 }]).includes('xlsx, csv, pdf'));
});

// ---------------------------------------------------------------- 승인 검토 카드: 막는 것/참고, 제안대로 고치기, 사유 칩
const chips = [{ value: 'strategic', label: '전략 가격' }, { value: 'market_entry', label: '시장 진입용' },
  { value: 'customer_agreed', label: '고객 협의 완료' }, { value: 'other', label: '기타' }];
const reviewQ = {
  id: 'rq', step: 'REVIEW', title: '승인 전 확인 — 막는 것 1개 · 참고 2개', text: '…', options: [], submit_label: '결정 완료하고 보고서 만들기',
  fields: [
    { name: 'finding:PRICE_BELOW_COST', label: '5년가: 원가 $1.40보다 낮아 손실이에요', type: 'select', value: null,
      options: [{ value: 'apply', label: '제안대로 고치기' }, { value: 'fix', label: '돌아가서 고치기' }, { value: 'proceed', label: '이대로 진행' }],
      meta: { kind: 'block', level: '재검토', message: '5년가: 원가 $1.40보다 낮아 손실이에요',
        suggestion: { label: '5년 할인 25% → 19%', effect: '5년가 $1.41 ≥ 원가 $1.40', terms: { 5: 0.19 } }, fix_step: '기간별 가격' } },
    { name: 'reason:PRICE_BELOW_COST', label: '진행 사유', type: 'select', value: null, show_for: ['proceed'], options: chips },
    { name: 'reason_text:PRICE_BELOW_COST', label: '기타 사유', type: 'text', value: null, show_for: ['other'] },
    { name: 'finding:ODD_MIX', label: '원가 중 공간 비중 5%가 업계 기준 34%와 크게 달라요', type: 'select', value: 'ack',
      options: [{ value: 'ack', label: '확인' }, { value: 'fix', label: '고치기' }], meta: { kind: 'note', level: '조건부', message: '원가 중 공간 비중 5%가 업계 기준 34%와 크게 달라요', fix_step: '가정값 확인' } },
    { name: 'finding:THIN_MARKET', label: '시장 공개가격이 사업자 2곳뿐이에요', type: 'select', value: 'ack',
      options: [{ value: 'ack', label: '확인' }], meta: { kind: 'note', level: '조건부', message: '시장 공개가격이 사업자 2곳뿐이에요', fix_step: '' } }
  ]
};

test('remaining blocking decisions', () => {
  assert.equal(reviewRemaining([{ value: '' }]), 1);
  assert.equal(reviewRemaining([{ value: 'apply' }, { value: 'fix' }]), 0);
  assert.equal(reviewRemaining([{ value: 'proceed' }]), 1);                       // 사유 칩을 골라야
  assert.equal(reviewRemaining([{ value: 'proceed', chip: 'strategic' }]), 0);
  assert.equal(reviewRemaining([{ value: 'proceed', chip: 'other', text: '' }]), 1); // 기타는 짧은 글
  assert.equal(reviewRemaining([{ value: 'proceed', chip: 'other', text: '본부장 승인' }]), 0);
});

const jsonRes = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('start runs as a background job: polls progress until the session arrives', async () => {
  const calls = [], progress = [], waits = [];
  const steps = [
    { jobId: 'j1', status: 'queued', total: 2, done: 0, ahead: 1 },
    { jobId: 'j1', status: 'reading', total: 2, done: 0, current: '01.pdf', page: 2, pages: 3 },
    { jobId: 'j1', status: 'analyzing', total: 2, done: 2 },
    { jobId: 'j1', status: 'done', total: 2, done: 2, session: { id: 's9', step: 'ASSUMPTIONS' } }
  ];
  let i = 0;
  const fake = async (url, init) => { calls.push([url, init?.method || 'GET']); return jsonRes(i === 0 ? 202 : 200, steps[i++]); };
  const s = await startSession([new File(['a'], '01.pdf'), new File(['b'], '02.pdf')], {}, fake,
    { onProgress: j => progress.push(jobProgressText(j)), wait: async ms => { waits.push(ms); } });
  assert.equal(s.id, 's9');
  assert.deepEqual(calls.map(c => c[0]), ['/agent/v1/agent/jobs', '/agent/v1/agent/jobs/j1', '/agent/v1/agent/jobs/j1', '/agent/v1/agent/jobs/j1']);
  assert.ok(waits.every(ms => ms === JOB_POLL_MS));
  assert.deepEqual(progress.slice(0, 3), ['앞선 문서 읽기 1건을 기다리는 중', '문서 읽는 중 1/2 · 01.pdf (2/3쪽)',
    '문서를 다 읽었어요. 항목을 분류하고 원가를 대조하는 중']);
});

test('job errors surface the server message; a lost job stops polling', async () => {
  const failed = async (url) => jsonRes(url.endsWith('/jobs') ? 202 : 200, url.endsWith('/jobs')
    ? { jobId: 'j2', status: 'reading', total: 1, done: 0 }
    : { jobId: 'j2', status: 'error', error: { code: 'FILE_UNREADABLE', message: "'a.pdf' 파일을 읽지 못했어요." } });
  await assert.rejects(startSession(new File(['x'], 'a.pdf'), {}, failed, { wait: async () => {} }), /a\.pdf' 파일을 읽지 못했어요/);
  const lost = async (url) => url.endsWith('/jobs') ? jsonRes(202, { jobId: 'j3', status: 'queued', total: 1 })
    : jsonRes(404, { code: 'JOB_NOT_FOUND', message: '문서 읽기 작업을 찾을 수 없어요. 처음부터 다시 시작해 주세요.' });
  await assert.rejects(startSession(new File(['x'], 'a.pdf'), {}, lost, { wait: async () => {} }), /찾을 수 없어요/);
});

test('polling survives brief network drops and stops when cancelled', async () => {
  let n = 0;
  const flaky = async (url) => {
    if (url.endsWith('/jobs')) return jsonRes(202, { jobId: 'j4', status: 'reading', total: 1 });
    n += 1;
    if (n <= 2) throw new TypeError('Failed to fetch');
    return jsonRes(200, { jobId: 'j4', status: 'done', session: { id: 's4' } });
  };
  assert.equal((await startSession(new File(['x'], 'a.pdf'), {}, flaky, { wait: async () => {} })).id, 's4');
  let polled = 0;
  const slow = async (url) => { if (!url.endsWith('/jobs')) polled += 1; return jsonRes(url.endsWith('/jobs') ? 202 : 200, { jobId: 'j5', status: 'reading', total: 1 }); };
  await assert.rejects(startSession(new File(['x'], 'a.pdf'), {}, slow, { wait: async () => {}, cancelled: () => true }), e => e.name === 'AbortError');
  assert.equal(polled, 0);
});

test('falls back to the waiting call when the agent has no job API yet', async () => {
  const calls = [];
  const old = async (url, init) => { calls.push(url); return url.endsWith('/jobs') ? jsonRes(404, { detail: 'Not Found' }) : jsonRes(200, { id: 's-old' }); };
  const s = await startSession([new File(['a'], '01.pdf'), new File(['b'], '02.pdf')], { modelId: '29' }, old);
  assert.equal(s.id, 's-old');
  assert.deepEqual(calls, ['/agent/v1/agent/jobs', '/agent/v1/agent/sessions']);
});

test('choosing fix turns the review button into going back to that step', () => {
  assert.deepEqual(reviewSubmit([{ value: 'ack', step: '기간별 가격' }], '결정 완료하고 보고서 만들기'),
    { fix: false, label: '결정 완료하고 보고서 만들기', note: '' });
  const sub = reviewSubmit([{ value: 'fix', step: '기간별 가격' }, { value: 'fix', step: '가정값 확인' }, { value: 'ack', step: '시장 비교' }], '결정 완료하고 보고서 만들기');
  assert.equal(sub.label, "'가정값 확인' 단계로 돌아가 고치기");  // 여러 개면 가장 앞 단계 (서버 FIX_ORDER와 같다)
  assert.ok(sub.fix && sub.note.startsWith("고치기 2개 · '가정값 확인' 단계부터 다시 계산한 뒤") && sub.note.includes('보고서는 그다음에'));
});

test('only answered earlier stages are valid back targets', () => {
  assert.equal(backTarget({ answered: ['MISSING', 'ASSUMPTIONS'] }, 'TERMS'), 'ASSUMPTIONS');
  assert.equal(backTarget({ answered: [] }, 'ASSUMPTIONS'), null);
});

test('invoice Vue inputs, step warnings and approval decisions render against API questions', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom' });
  try {
    async function render(name, props) {
      const { default: component } = await server.ssrLoadModule('/src/components/cost/' + name + '.vue');
      return renderToString(createSSRApp(component, props));
    }
    const upload = await render('InvoiceUpload', {});
    for (const fragment of ['data-ca-drop', '.xlsx,.csv,.pdf', 'multiple', 'disabled', '항목명만 AI에 보냅니다']) assert.ok(upload.includes(fragment), fragment);
    const steps = await render('InvoiceProgress', { session: reviewed });
    for (const fragment of ['8/8 단계', '재검토 필요', 'aria-expanded="false"']) assert.ok(steps.includes(fragment), fragment);
    const summary = await render('InvoiceSummary', { session });
    assert.ok(summary.includes('#NUM &lt;x&gt;') && !summary.includes('#NUM <x>'));
    assert.ok(summary.includes('총액 대조') && summary.includes('임차료·공간에 포함'));
    const card = await render('InvoiceQuestion', { session });
    for (const fragment of ['누락 확인', 'amount', 'aria-checked="true"']) assert.ok(card.includes(fragment), fragment);
    const review = await render('InvoiceQuestion', {session: {...session, question: reviewQ}});
    for (const fragment of ['승인 전 확인', '막는 것', '권장 조치', 'ca-rv-actions', 'disabled']) assert.ok(review.includes(fragment), fragment);
  } finally {
    await server.close();
  }
});
