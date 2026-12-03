import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderStart, renderStepper, renderQuestion, renderResult, renderSummary, renderWorkspace, renderMarket,
  progressOf, money, startSession, sendAnswer, reportUrl, priceFigures, marketGap } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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

test('the completed report exposes the sensitivity review action', () => {
  const completed = {
    ...session, step: 'DONE', report_ready: true, assumptions: { model_name: 'B200' },
    simulation: { candidatePrice: '4.125', hourlyCost: '3', annualCost: '50000',
      appliedAssumptions: { gpuCount: 8, utilization: '0.75' } }
  };
  const html = renderResult(completed);
  assert.match(html, /data-ca-send>수익성 · 시뮬레이션 검토/);
  // 버튼 줄이 사용 흐름 순서: 산출물(PDF·엑셀) → 다음 단계 → 새로 시작
  assert.ok(html.indexOf('download>견적 근거서') < html.indexOf('data-ca-send') && html.indexOf('data-ca-send') < html.indexOf('data-ca-reset'));
  assert.match(html, /사용 방법 안내부터 열립니다/);
  // 다음 흐름이 보인다: 청구서 분석(완료) → 제안가 × 수익성 분석(다음) → 장기계약 시뮬레이션
  assert.match(html, /<ol class="ca-flow"[^>]*><li class="is-done"><b>✓<\/b>청구서 분석<\/li><li class="is-next" aria-current="step"><b>2<\/b>제안가 × 수익성 분석<\/li><li><b>3<\/b>장기계약 시뮬레이션<\/li><\/ol>/);
  assert.ok(html.indexOf('data-ca-reset') < html.indexOf('class="ca-next"'), '버튼 줄 아래에 흐름 설명');
  assert.doesNotMatch(renderResult({ ...completed, report_ready: false }), /ca-next/);
  assert.doesNotMatch(renderResult({ ...completed, report_ready: false }), /data-ca-send/);
  assert.doesNotMatch(renderResult({ ...completed, simulation: { candidatePrice: '4.125' } }), /data-ca-send/);
});

test('progress counts finished steps and finds the current step', () => {
  const p = progressOf(session);
  assert.equal(p.done, 1); assert.equal(p.total, 7); assert.equal(p.pct, 14); assert.equal(p.current.key, 'MISSING');
  assert.equal(progressOf({ ...session, step: 'DONE', board: board.map(b => ({ ...b, status: 'DONE' })) }).pct, 100);
});

test('start screen has a drop zone, no GPU inputs and disabled start until a file is chosen', () => {
  const html = renderStart([{ id: '29', name: 'H200' }]);
  assert.ok(html.includes('data-ca-drop') && html.includes('data-ca-start disabled'));
  // GPU 모델·수는 분석 중 질문이나 결과 화면의 직접 입력으로 정한다
  assert.ok(!html.includes('data-ca-model') && !html.includes('data-ca-gpu') && !html.includes('GPU 정보'));
  assert.ok(html.includes('항목명만 AI에 보냅니다'));
});

test('stepper shows 7 steps, progress bar and the current step state', () => {
  const html = renderStepper(session);
  assert.equal((html.match(/<li /g) || []).length, 7);
  assert.ok(html.includes('aria-valuenow="14"') && html.includes('1/7 단계 · 14%'));
  assert.ok(html.includes('aria-current="step"') && html.includes('확인 필요'));
});

test('question card: radio options with conditional fields, no form or submit inputs', () => {
  const html = renderQuestion(question, session);
  assert.ok(html.includes('STEP 2 · 누락 확인'));
  assert.ok(html.includes('class="ca-opt" role="radio" data-choice="amount" aria-pressed="true"'));
  assert.ok(html.includes('data-show-for="amount"'));
  assert.ok(!html.includes('<form') && !html.includes('type="submit"'));
  const simple = renderQuestion({ ...question, fields: [] }, session);
  assert.ok(simple.includes('data-choice="amount" data-submit'));
});

test('summary panel shows confirmed facts and escapes the LLM disclosure', () => {
  const html = renderSummary(session);
  assert.ok(html.includes('AI 분류') && html.includes('1.08억 원') && html.includes('임차료·공간에 포함'));
  assert.ok(html.includes('#NUM &lt;x&gt;'));
});

test('result shows the price, market position marker, terms and actions', () => {
  const done = { ...session, step: 'DONE', question: null, report_ready: true, simulation: {
    hourlyCost: '2.52', candidatePrice: '6.05', annualCost: '565125.12',
    appliedAssumptions: { gpuCount: 32, utilization: '0.8' } },
    assumptions: { model_name: 'H100', target_rate: 0.58 }, market: { count: 22, providers: 4, min: 3.99, median: 6.05, max: 10, candidate: 6.05, position: '사업자 중앙값 수준' },
    terms: [{ years: 3, discount_rate: 0.15, price: 5.14 }], summary: ['요약'] };
  const html = renderResult(done);
  assert.ok(html.includes('제안가 $6.05') && html.includes('3년 계약가'));
  assert.ok(html.includes(reportUrl('s1')) && html.includes('data-ca-send'));
  assert.ok(renderMarket(done.market).includes('class="ca-me"'));
  assert.ok(renderWorkspace(done).includes('모든 단계를 마쳤습니다'));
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

import { renderLive, pendingSession, boardAt, WAIT_HINTS } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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

test('live card shows the activity feed and rotating hint while waiting', () => {
  const s = { ...pendingSession('c.xlsx', {}), step: 'ANALYZE' };
  const waiting = renderLive(s, { waiting: true, hint: WAIT_HINTS.ANALYZE[1] });
  assert.ok(waiting.includes('에이전트 작업 중') && waiting.includes('ca-live-hint') && waiting.includes('AI에 항목 분류'));
  const feed = renderLive(s, { feed: [{ kind: 'tool', message: '분류 <b>' }, { kind: 'result', message: '완료' }] });
  assert.ok(feed.includes('&lt;b&gt;') && feed.includes('aria-current="true"'));
  assert.ok(!feed.includes('ca-live-hint'));
});

import { shortSummary, fmtElapsed } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

test('step summaries stay on one line: long text keeps only its first phrase, full text in the tooltip', () => {
  assert.equal(shortSummary('B300 8장 · 마진 20%'), 'B300 8장 · 마진 20%');
  assert.equal(shortSummary('사업자 중앙값 대비 -38% · 사업자 5곳 중 1곳보다 비쌈'), '사업자 중앙값 대비 -38%');
  const html = renderStepper({ ...session, board: session.board.map((b, i) => i === 0 ? { ...b, summary: '사업자 중앙값 대비 -38% · 사업자 5곳 중 1곳보다 비쌈' } : b) });
  assert.ok(html.includes('title="사업자 중앙값 대비 -38% · 사업자 5곳 중 1곳보다 비쌈">사업자 중앙값 대비 -38%</span>'));
  assert.ok(html.includes('class="ca-ic ca-ic-check"') && html.includes('class="ca-line"'));
});

test('elapsed agent time is formatted in seconds and minutes', () => {
  assert.equal(fmtElapsed(12400), '12초');
  assert.equal(fmtElapsed(65000), '1분 05초');
});

test('completed workspace shows questions and results with activity below and no reading checkpoint', () => {
  const question = renderWorkspace(session);
  assert.ok(question.includes('data-qid="q1"') && question.includes('ca-activity'));
  const result = renderWorkspace({...session, step:'DONE', question:null, simulation:{hourlyCost:2,candidatePrice:3}, terms:[], summary:[]});
  assert.ok(result.includes('class="ca-terms"') && result.includes('ca-activity'));
  for (const html of [question,result]) {
    assert.ok(!html.includes('data-ca-countdown') && !html.includes('data-ca-continue') && !html.includes('data-ca-review'));
  }
});

// ---------------------------------------------------------------- 2순위: 승인 검토 · 묶음 카드 · 보고서
import { hiddenFields, reportHtmlUrl, reportPdfUrl, stepLevel, renderFlagPanel, flagResolution, summaryTone } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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

test('result shows the verdict and opens the one-page report in a new tab', () => {
  const done = { ...session, id: 's1', step: 'DONE', question: null, report_ready: true,
    simulation: { hourlyCost: '2.52', candidatePrice: '3.15' }, assumptions: { target_rate: 0.2 }, market: null, terms: [], summary: [],
    approval: { verdict: '조건부', reasons: ['원가 중 공간 비중 5%가 업계 기준 34%와 크게 달라요'] } };
  const html = renderResult(done);
  assert.ok(html.includes('class="ca-checks" data-level="mid"') && html.includes('<b class="ca-verdict-word">조건부</b>') && html.includes('업계 기준 34%'));
  assert.ok(html.indexOf('ca-checks') < html.indexOf('ca-terms'), '판정과 확인할 점은 기간별 가격보다 먼저 (제안가 옆) 나온다');
  assert.ok(!html.includes('권고:'));
  assert.ok(html.includes(`href="${reportPdfUrl('s1')}"`) && html.includes('target="_blank"') && html.includes('승인 보고서 PDF 저장'));
  assert.ok(reportHtmlUrl('s1').endsWith('/agent/sessions/s1/report.html'));
  assert.ok(reportPdfUrl('s1').endsWith('/agent/sessions/s1/report.html?print=1'));
});

test('result shows contract prices against cost without the cost + margin breakdown', () => {
  const done = { ...session, step: 'DONE', question: null, report_ready: true,
    simulation: { hourlyCost: '2.52', candidatePrice: '6.05' }, assumptions: { target_rate: 0.58 }, market: null, summary: [],
    terms: [{ years: 3, discount_rate: 0.15, price: 5.14 }, { years: 5, discount_rate: 0.6, price: 2.41 }] };
  const html = renderResult(done);
  // 원가 + 마진 = 제안가 세 칸 구성은 없앴다 (#132). 대신 머리글 제안가 아래 한 줄로, 화면 숫자끼리 맞게
  assert.ok(!html.includes('ca-build') && !html.includes('<span>마진</span>'));
  assert.ok(html.includes('<dt>시간당 원가</dt><dd>$2.52</dd>') && html.includes('<dt>마진</dt><dd>$3.53</dd>') && html.includes('<dt>매출 대비 마진율</dt><dd>58%</dd>'));
  assert.ok(html.includes('<span>GPU·시간당 제안가</span><strong>$6.05</strong>'));
  assert.ok(html.includes('온디맨드 (제안가)') && html.includes('+$2.62'));
  assert.ok(/<tr data-loss><th scope="row">5년 계약가<\/th>[\s\S]*?−\$0\.11<small>원가 미달<\/small>/.test(html));
  assert.equal((html.match(/data-loss/g) || []).length, 1);
  const missing = renderResult({ ...done, simulation: { candidatePrice: '6.05' }, terms: [] });
  assert.ok(missing.includes('온디맨드 (제안가)') && !missing.includes('data-loss'));
});

// ---------------------------------------------------------------- '!' 단계: 무게·사유·처리 방법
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

test('stepper shows a flag per warning step and the panel explains reason and where it is resolved', () => {
  const html = renderStepper(reviewed);
  assert.equal((html.match(/<li /g) || []).length, 8);
  assert.ok(html.includes('data-ca-flag="TERMS" aria-expanded="false"') && html.includes('재검토 필요'));
  assert.ok(html.includes('data-level="high"') && html.includes('id="ca-flag-panel"'));
  const open = renderStepper(reviewed, 'TERMS');
  assert.ok(open.includes('data-ca-flag="TERMS" aria-expanded="true"'));
  assert.ok(open.includes('5년 가격이 원가($1.40)보다 낮습니다') && open.includes('5년가: 원가 $1.40보다 낮아 손실이에요'));
  assert.ok(open.includes('사유를 적어도 판정이 바뀌지 않아요'));
  const market = renderFlagPanel(reviewed, 'MARKET');
  assert.ok(market.includes('&#39;그대로 유지&#39;를 골라') && market.includes('입력이 잘못된 것이 아니라') && market.includes('진행 사유: 전략 가격'));
  const waiting = { ...reviewed, approval: null, step: 'REVIEW' };
  assert.ok(flagResolution(waiting.board[2], waiting, 'mid').includes("마지막 '승인 검토' 단계"));
  assert.equal(renderFlagPanel(reviewed, 'ANALYZE'), '');
});

test('result lists findings by level with reason and related step, and colours summary lines', () => {
  const html = renderResult(reviewed);
  assert.ok(html.includes('class="ca-checks" data-level="high"') && html.includes('확인할 점 3개 · 재검토 1 · 조건부 2'));
  assert.ok(html.includes('<tr data-level="high"><td><span class="ca-lv" data-level="high">재검토</span></td>'));
  assert.ok(/진행 사유: 전략 가격<\/small><\/td>\s*<td>시장 비교<\/td>/.test(html) && html.includes('<td>기간별 가격</td>'));
  assert.equal(summaryTone('5년 계약가 $1.310 (할인 25%).', reviewed), 'bad');
  assert.equal(summaryTone('3년 계약가 $1.480 (할인 15%).', reviewed), '');
  assert.equal(summaryTone('승인 검토 판정: 재검토.', reviewed), 'bad');
  assert.equal(summaryTone('자동 검증 6/7 통과.', reviewed), 'bad');
  assert.equal(summaryTone('자동 검증 7/7 통과.', reviewed), '');
  assert.equal(summaryTone('시장 공개가격 5개 기준 시장 최저가보다 낮음 (중앙값 $2.50).', reviewed), 'warn');
  assert.ok(html.includes('<li data-tone="bad">5년 계약가 $1.310'));
});

test('upload accepts PDF bills as well as Excel and CSV', () => {
  const html = renderStart([]);
  assert.ok(html.includes('accept=".xlsx,.csv,.pdf"'));
  assert.ok(html.includes('PDF'));
});

// ---------------------------------------------------------------- 여러 부서 문서 · 기준표 · 천천히 보여 주는 확인할 점
import { renderSheet, renderIssues, eventDelay, fileLabel } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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

test('start screen allows several files', () => {
  assert.ok(renderStart([]).includes('multiple'));
});

const sheet = { cells: {
  acquisition: { key: 'acquisition', value: 1009000000, unit: '원', currency: 'KRW', status: 'filled', grade: '사내 문서 · 교차 확인 2건',
    sources: [{ doc: '01_구매팀.pdf', page: 1, row: 10 }, { doc: '04_재무회계팀.pdf', page: 1, row: 6 }], note: '', owner: '구매팀·재무회계팀' },
  electricity: { key: 'electricity', value: null, unit: '', status: 'conflict', sources: [], note: '', owner: '시설운영팀',
    candidates: [{ doc: '03', text: '57,600,000원' }, { doc: '09', text: '60,000,000원' }] },
  utilization: { key: 'utilization', value: 0.7, unit: '%', status: 'filled', sources: [{ doc: '06_영업팀.pdf', row: 9 }], note: '문장 교차 확인 일치' },
  memory: { key: 'memory', value: null, status: 'empty', sources: [] }
}, notices: ['x.pdf: 문서 종류를 확인해 주세요'] };

test('cost sheet table shows value, sources, conflicts and notices', () => {
  const html = renderSheet({ sheet, sheet_answers: {} });
  assert.ok(html.includes('서버·GPU 취득비') && html.includes('10.09억 원') && html.includes('01_구매팀.pdf'));
  assert.ok(html.includes('교차 확인 2건') && html.includes('70%'));
  assert.ok(html.includes('충돌') && html.includes('57,600,000원') && html.includes('60,000,000원'));
  assert.ok(html.includes('문서 종류를 확인해 주세요'));
  assert.ok(!html.includes('메모리'));  // 빈 비핵심 칸은 표에 넣지 않음
  assert.equal(renderSheet({}), '');
});

test('warnings and questions are held longer than routine lines', () => {
  assert.ok(eventDelay({ kind: 'warn' }) >= 1500 && eventDelay({ kind: 'warn' }) > 2 * eventDelay({ kind: 'answer' }));
  assert.ok(eventDelay({ kind: 'ask' }) > eventDelay({ kind: 'think' }));
});

test('issues found in a step stay pinned above the next card', () => {
  const warns = [{ step: 'ANALYZE', kind: 'warn', message: '총액이 맞지 않아요' }, { step: 'MISSING', kind: 'ask', message: '전력 칸이 비었어요' },
    { step: 'ANALYZE', kind: 'think', message: '판단' }];
  const html = renderIssues(warns);
  assert.ok(html.includes('확인할 점 2개') && html.includes('총액이 맞지 않아요') && html.includes('전력 칸이 비었어요'));
  assert.ok(!html.includes('판단'));
  assert.equal(renderIssues([{ kind: 'result', message: 'ok' }]), '');
  const ws = renderWorkspace({ ...session, sheet }, { issues: warns });
  assert.ok(ws.indexOf('확인할 점 2개') < ws.indexOf('ca-question'));
  assert.ok(ws.includes('원가 기준표'));
});

// ---------------------------------------------------------------- 최종 리뷰: 확인할 점은 끝·중단 화면에도, 질문만으로는 늘지 않음
import { isIssue, followFeed } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

test('only warnings and missing-value questions count as issues', () => {
  assert.equal(isIssue({ kind: 'warn', step: 'ANALYZE' }), true);
  assert.equal(isIssue({ kind: 'ask', step: 'MISSING' }), true);
  assert.equal(isIssue({ kind: 'ask', step: 'ASSUMPTIONS' }), false);
  assert.equal(renderIssues([{ kind: 'ask', step: 'TERMS', message: '할인율' }]), '');
});

test('issues stay pinned on the result and on a stopped run', () => {
  const warns = [{ step: 'SIMULATE', kind: 'warn', message: '원가 계산 실패' }];
  const done = { ...session, step: 'DONE', question: null, simulation: { hourlyCost: 2, candidatePrice: 2.5 }, report_ready: true };
  assert.ok(renderWorkspace(done, { issues: warns }).includes('원가 계산 실패'));
  const stopped = { ...session, step: 'DONE', question: null, simulation: null };
  const html = renderWorkspace(stopped, { issues: warns });
  assert.ok(html.includes('원가 계산 실패') && html.indexOf('원가 계산 실패') < html.indexOf('에이전트가 멈췄습니다'));
});

test('live feed stops following once an issue line is shown', () => {
  assert.equal(followFeed([{ kind: 'think' }, { kind: 'result' }]), true);
  assert.equal(followFeed([{ kind: 'warn', step: 'ANALYZE' }, { kind: 'result' }]), false);
});

// ---------------------------------------------------------------- 사용자가 이해할 수 있는 오류 문구
import { errorMessage } from '../docker_erd_20261117/app/web/static/bill-import.mjs';
import { checkUpload } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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
import { renderReview, reviewRemaining } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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

test('review card: blocking items first with the suggestion and three actions, notes as a light list', () => {
  const html = renderReview(reviewQ, { approval: { verdict: '재검토' }, simulation: { hourlyCost: 1.4, candidatePrice: 1.74 } });
  assert.ok(html.includes('ca-review') && html.includes('막는 것') && html.includes('참고'));
  assert.ok(html.indexOf('PRICE_BELOW_COST') < html.indexOf('ODD_MIX'));
  assert.ok(html.includes('5년 할인 25% → 19%') && html.includes('5년가 $1.41 ≥ 원가 $1.40'));
  for (const v of ['apply', 'fix', 'proceed']) assert.ok(html.includes(`data-value="${v}"`));
  assert.ok(html.includes('전략 가격') && html.includes('시장 진입용') && html.includes('고객 협의 완료') && html.includes('기타'));
  assert.ok(!html.includes('<textarea') && !/진행 사유<\/span><input/.test(html));  // 긴 사유 입력칸 없음
  assert.ok(html.includes('보고서에 단서로 들어가요'));
  assert.equal((html.match(/data-rv-toggle=/g) || []).length, 1);  // 고칠 수 있는 참고만 '고치기'
  assert.ok(html.includes('결정 완료하고 보고서 만들기') && html.includes('막는 것 1개 남음') && /data-submit[^>]*disabled/.test(html));
  assert.ok(html.includes('재검토') && html.includes('$1.74') && html.includes('$1.40'));
});

test('review card does not reuse the stepper dot class (its 8px legend style shrank the step dots)', () => {
  const html = renderReview(reviewQ, { approval: { verdict: '재검토' }, simulation: { hourlyCost: 1.4, candidatePrice: 1.74 } });
  assert.ok(!/class="ca-dot\b/.test(html));
  assert.ok(!html.includes('💡'));
});

test('review card reads like a business form: summary table, recommended action row, segmented actions', () => {
  const html = renderReview(reviewQ, { approval: { verdict: '재검토' }, simulation: { hourlyCost: 1.4, candidatePrice: 1.74 } });
  assert.ok(html.includes('class="ca-rv-summary"'));
  for (const label of ['막는 것', '참고', '제안가', '시간당 원가']) assert.ok(html.includes(`<dt>${label}</dt>`));
  assert.ok(html.includes('권장 조치'));
  assert.ok(html.includes('ca-rv-level') && html.includes('>재검토<'));
});

test('remaining blocking decisions', () => {
  assert.equal(reviewRemaining([{ value: '' }]), 1);
  assert.equal(reviewRemaining([{ value: 'apply' }, { value: 'fix' }]), 0);
  assert.equal(reviewRemaining([{ value: 'proceed' }]), 1);                       // 사유 칩을 골라야
  assert.equal(reviewRemaining([{ value: 'proceed', chip: 'strategic' }]), 0);
  assert.equal(reviewRemaining([{ value: 'proceed', chip: 'other', text: '' }]), 1); // 기타는 짧은 글
  assert.equal(reviewRemaining([{ value: 'proceed', chip: 'other', text: '본부장 승인' }]), 0);
});

test('non-review questions keep the generic card', () => {
  const html = renderQuestion({ ...question }, session);
  assert.ok(!html.includes('ca-review'));
});

const reportFields = [
  ['report_doc_no', '문서번호'], ['report_dept', '작성부서'], ['report_author', '작성자 (직급 성명)'],
  ['proposer_org', '제안사 (기업·기관명)'], ['proposer_contact', '제안사 담당자 (성명 / 연락처)'],
  ['schedule_start', '추진 시작일'], ['schedule_end', '추진 종료일']
].map(([name, label]) => ({ name, label, type: 'text', required: false, value: name === 'report_dept' ? '사업기획팀' : null,
  hint: '예시', meta: { group: 'report' } }));

test('review card asks report cover info with text and date inputs, even with nothing to decide', () => {
  const q = { ...reviewQ, title: '승인 전 확인 — 막는 것 0개 · 참고 0개', fields: reportFields };
  const html = renderReview(q, { approval: { verdict: '승인 권고' }, simulation: { hourlyCost: 2.65, candidatePrice: 3.53 } });
  assert.ok(html.includes('보고서 표지 정보') && html.includes('비우면 보고서에 기입 칸으로 남아요'));
  for (const [name] of reportFields.map(f => [f.name])) assert.ok(html.includes(`name="${name}"`), name);
  assert.equal((html.match(/type="date"/g) || []).length, 2);
  assert.ok(html.includes('value="사업기획팀"') && html.includes('모두 정했어요') && !html.includes('data-submit disabled'));
});

import { jobProgressText, JOB_POLL_MS } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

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

test('displayed cost, margin and price always add up, with KRW below and the market gap next to the price', () => {
  const done = { ...session, step: 'DONE', question: null, report_ready: true, docs: [{}, {}],
    simulation: { hourlyCost: '1.396', candidatePrice: '1.7449' },
    assumptions: { model_name: 'H100', gpu_count: 32, utilization: 0.7, target_rate: 0.2, fx_krw_per_usd: 1350 },
    market: { count: 50, providers: 6, min: 3.43, median: 6.19, max: 15.98, candidate: 1.7449, position: '시장 최저가보다 낮음' },
    terms: [{ years: 5, discount_rate: 0.3, price: 1.2214 }], summary: ['요약'] };
  const f = priceFigures(done);
  assert.equal(f.cost, 1.4); assert.equal(f.price, 1.74); assert.equal(f.margin, 0.34);
  assert.equal(f.costWon + f.marginWon, f.priceWon);
  const html = renderResult(done);
  assert.ok(html.includes('<dd>$1.40<small>1,885원</small></dd>') && html.includes('<dd>$0.34<small>471원</small></dd>') && html.includes('<dd>20%</dd>'), '마진 = 찍힌 제안가 − 찍힌 원가, 원화 함께');
  assert.ok(html.includes('<strong>$1.74</strong><em>2,356원</em>') && html.includes('제안가 = 시간당 원가 ÷ (1 − 목표 이익률 20%)') && html.includes('GPU 32장 × 8,760시간 × 가동률 70%'));
  assert.ok(html.includes('H100 32장 · 가동률 70% 기준'));
  assert.ok(html.includes('<div data-tone="warn"><dt>시장 공개가격 대비</dt><dd>−49%<small>최저가 $3.43보다 낮음</small></dd></div>'));
  assert.ok(html.includes('class="ca-loss-note"') && html.includes('5년 계약가가 원가보다 $0.18'));
  assert.ok(html.includes('새 문서로 시작') && !html.includes('새 청구서'));
  assert.deepEqual(marketGap(done.market, 5), { tone: '', text: '시장 범위 안 (중앙값 $6.19)', value: '범위 안', note: '중앙값 $6.19' });
});

test('a finished session counts every step as done and says how many points remain', () => {
  const board = ['ANALYZE', 'MISSING', 'ASSUMPTIONS', 'SIMULATE', 'MARKET', 'TERMS', 'REVIEW', 'REPORT']
    .map(k => ({ key: k, title: k, status: k === 'REVIEW' ? 'WAITING' : 'DONE', summary: '' }));
  const done = { ...session, step: 'DONE', board, docs: [{}], approval: { verdict: '조건부', findings: [{ level: '조건부', message: 'a' }, { level: '조건부', message: 'b' }] } };
  assert.equal(progressOf(done).done, 8);
  const html = renderStepper(done);
  assert.ok(html.includes('완료 · 확인할 점 2개') && html.includes('8/8 단계') && !html.includes('88%'));
  assert.ok(html.includes('문서 분석'));
});

test('result hides the automatic note reason but keeps a reason the user chose', () => {
  const done = { ...session, step: 'DONE', question: null, simulation: { hourlyCost: '1', candidatePrice: '1.2' }, assumptions: {}, terms: [], summary: [],
    approval: { verdict: '재검토', findings: [{ level: '조건부', message: 'a', reason: '참고 확인' }, { level: '재검토', message: 'b', reason: '전략 가격' }] } };
  const html = renderResult(done);
  assert.ok(!html.includes('참고 확인') && html.includes('진행 사유: 전략 가격'));
});

import { parseHint, docLabel } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';
test('assumption sources become short document chips and a cross-check badge', () => {
  const h = parseHint('01_구매팀_장비 도입 견적 명세.pdf · 02_인프라운영팀_GPU 구성 및 공급 용량 명세.pdf · 사내 문서 · 문장 교차 확인 일치 (02_인프라운영팀_GPU 구성 및 공급 용량 명세.pdf 32장)');
  assert.deepEqual(h.docs.map(d => docLabel(d).short), ['01 구매팀', '02 인프라운영팀']);
  assert.deepEqual(h.check, { ok: true, value: '32장', rest: '' });
  const fx = parseHint('07_자금팀_가격 검토용 환율 기준.pdf · 사내 문서 · 한국수출입은행 2026-11-23 1,337과 +1.0%');
  assert.deepEqual(fx.notes, ['한국수출입은행 2026-11-23 1,337과 +1.0%']);
  assert.deepEqual(parseHint('01_구매팀_x.pdf · 사내 문서 (H100 80GB)').notes, ['H100 80GB']);
  assert.deepEqual(parseHint('제안값 5년: 미래에셋 보고서').notes, ['제안값 5년: 미래에셋 보고서']);
  const q = { id: 'q', step: 'ASSUMPTIONS', title: '가정값 확인', text: '', options: [], submit_label: '이 값으로 계산',
    fields: ['a', 'b', 'c', 'd'].map(n => ({ name: n, label: n, type: 'number', value: 1, hint: '06_영업팀_가동률 계획.pdf · 사내 문서 · 문장 교차 확인 불일치 (06_영업팀_가동률 계획.pdf 75%)' })) };
  const html = renderQuestion(q, {});
  assert.ok(html.includes('class="ca-ftable"') && html.includes('title="06_영업팀_가동률 계획.pdf">06 영업팀</span>'));
  assert.ok(html.includes('data-ok="false">표와 문장 다름 · 75%') && (html.match(/class="ca-field ca-frow"/g) || []).length === 4);
});

import { fxBasis } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';
test('fx basis names the treasury document and the external reference', () => {
  const b = fxBasis({ fx_krw_per_usd: 1380, sources: { fx_krw_per_usd: '07_자금팀_가격 검토용 환율 기준.pdf · 사내 문서 · 한국수출입은행 2026-11-23 1,337과 +3.2%' } });
  assert.deepEqual(b, { value: '1,380원/달러', source: '07 자금팀 가격 검토용 환율 기준', ext: '한국수출입은행 2026-11-23 고시 1,337원 대비 +3.2%' });
  assert.equal(fxBasis({ fx_krw_per_usd: 1350, sources: { fx_krw_per_usd: '한국수출입은행 2026-12-03 기준' } }).ext, '한국수출입은행 2026-12-03 기준');
  assert.equal(fxBasis({}), null);
});

import { sheetOverrides } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';
test('cost sheet shows the value the user changed in red, with the document value struck through', () => {
  const cell = (key, value, extra = {}) => ({ key, value, status: 'filled', sources: [{ doc: '02_인프라운영팀_GPU.pdf' }], grade: '사내 문서', note: '', ...extra });
  const s = { sheet: { cells: { gpu_count: cell('gpu_count', 32, { unit: '장' }), utilization: cell('utilization', 0.7, { unit: '%' }),
      fx_krw_per_usd: cell('fx_krw_per_usd', 1350, { unit: 'KRW/USD' }), gpu_model: cell('gpu_model', 'H100 80GB') }, notices: [] },
    assumptions: { confirmed: true, gpu_count: 64, utilization: 0.7, fx_krw_per_usd: 1350, model_name: 'H100' }, sheet_answers: {} };
  assert.deepEqual(Object.keys(sheetOverrides(s)), ['gpu_count']);
  const html = renderSheet(s);
  assert.ok(html.includes('<tr data-status="filled" data-changed><th scope="row">GPU 수</th>'));
  assert.ok(html.includes('<b class="ca-changed">64장</b><small>문서 값 <s>32장</s></small>'));
  assert.ok(html.includes('담당자 수정 1칸') && html.includes('GPU 수 32장 → 64장'));
  assert.equal((html.match(/data-changed/g) || []).length, 1);
  assert.deepEqual(sheetOverrides({ ...s, assumptions: { ...s.assumptions, confirmed: false } }), {});
});

import { reviewSubmit } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';
test('choosing fix turns the review button into going back to that step', () => {
  assert.deepEqual(reviewSubmit([{ value: 'ack', step: '기간별 가격' }], '결정 완료하고 보고서 만들기'),
    { fix: false, label: '결정 완료하고 보고서 만들기', note: '' });
  const sub = reviewSubmit([{ value: 'fix', step: '기간별 가격' }, { value: 'fix', step: '가정값 확인' }, { value: 'ack', step: '시장 비교' }], '결정 완료하고 보고서 만들기');
  assert.equal(sub.label, "'가정값 확인' 단계로 돌아가 고치기");  // 여러 개면 가장 앞 단계 (서버 FIX_ORDER와 같다)
  assert.ok(sub.fix && sub.note.startsWith("고치기 2개 · '가정값 확인' 단계부터 다시 계산한 뒤") && sub.note.includes('보고서는 그다음에'));
  const q = { id: 'q', step: 'REVIEW', title: '승인 전 확인', text: '', options: [], submit_label: '결정 완료하고 보고서 만들기', fields: [
    { name: 'finding:THIN_BREAKEVEN', type: 'select', value: 'fix', options: [{ value: 'ack' }, { value: 'fix' }], meta: { kind: 'note', message: '3년가 손익분기', fix_step: '기간별 가격' } }] };
  const html = renderQuestion(q, {});
  assert.ok(html.includes('data-mode="fix"') && html.includes(">&#39;기간별 가격&#39; 단계로 돌아가 고치기</button>") && html.includes('data-label="결정 완료하고 보고서 만들기"'));
});

import { backTarget, renderFixContext, BACK } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';
test('back button goes to the step the user answered just before', () => {
  assert.equal(BACK, '__back__');
  assert.equal(backTarget({ answered: ['ASSUMPTIONS'] }, 'TERMS'), 'ASSUMPTIONS');
  assert.equal(backTarget({ answered: ['MISSING', 'ASSUMPTIONS', 'TERMS'] }, 'REVIEW'), 'TERMS');
  assert.equal(backTarget({ answered: ['MISSING'] }, 'ASSUMPTIONS'), 'MISSING');
  assert.equal(backTarget({ answered: [] }, 'ASSUMPTIONS'), null);  // 첫 질문에는 버튼 없음
  const s = { ...session, answered: ['ASSUMPTIONS'] };
  const q = { id: 'q', step: 'TERMS', title: '할인율', text: '', options: [], submit_label: '기간별 가격 계산',
    fields: [{ name: 'discount_3', label: '3년', type: 'number', value: 8 }] };
  const html = renderQuestion(q, s);
  assert.ok(html.includes('data-back') && html.includes('단계로 돌아가기'));
  assert.ok(!renderQuestion({ ...q, step: 'ASSUMPTIONS' }, { ...session, answered: [] }).includes('data-back'));
});

test('a step reopened from review says why and what to change', () => {
  const s = { ...session, fix_context: [{ code: 'THIN_BREAKEVEN', message: '3년가 기준 가동률이 61% 아래로 떨어지면 손실이에요', step: 'TERMS',
    step_title: '기간별 가격', todo: '손익분기 가동률이 가정 가동률보다 10%p 넘게 낮아지도록 할인율을 낮추세요' }] };
  const box = renderFixContext(s, { step: 'TERMS' });
  assert.ok(box.includes('승인 검토에서 고치러 왔어요') && box.includes('61% 아래로') && box.includes('→ 손익분기 가동률이'));
  assert.equal(renderFixContext(s, { step: 'ASSUMPTIONS' }), '');
  const q = { id: 'q', step: 'REVIEW', title: '승인 전 확인', text: '', options: [], submit_label: '결정 완료하고 보고서 만들기', fields: [
    { name: 'finding:THIN_BREAKEVEN', type: 'select', value: 'ack', options: [{ value: 'ack' }, { value: 'fix' }],
      meta: { kind: 'note', message: '3년가 손익분기', fix_step: '기간별 가격', todo: '할인율을 낮추세요' } }] };
  const html = renderQuestion(q, {});
  assert.ok(html.includes('class="ca-rv-todo"') && html.includes("'기간별 가격'에서: 할인율을 낮추세요") && /ca-rv-todo"[^>]*hidden/.test(html));
});

import { humanActions, renderReviewLog } from '../docker_erd_20261117/app/web/static/cost-agent-ui.mjs';

test('review log groups agent work by step and separates what the reviewer confirmed or changed', () => {
  const s = {
    board: [
      { key: 'ANALYZE', title: '청구서 분석', status: 'DONE', summary: '총액 대조 일치', details: ['합계 일치'] },
      { key: 'MISSING', title: '누락 확인', status: 'DONE', summary: '운영비 확인', details: [] },
      { key: 'ASSUMPTIONS', title: '가정값 확인', status: 'DONE', summary: '', details: [] },
      { key: 'REVIEW', title: '승인 검토', status: 'DONE', summary: '조건부', details: ['숨김'] },
      { key: 'REPORT', title: '견적 근거서', status: 'PENDING', summary: '', details: [] },
    ],
    events: [
      { step: 'ANALYZE', kind: 'tool', message: '표 분류' },
      { step: 'MISSING', kind: 'answer', message: '연 1.8억 원 <입력>' },
    ],
    assumptions: { confirmed: true, gpu_count: 64 },
    sheet: { cells: { gpu_count: { key: 'gpu_count', value: 32, unit: '장', status: 'filled' } } },
    approval: { verdict: '조건부', findings: [{ level: '조건부', message: '전력 단가', reason: '별첨 확인' }, { level: '조건부', message: 'x', reason: '참고 확인' }] },
    summary: ['요약 한 줄'],
  };
  assert.deepEqual(humanActions(s, 'MISSING').map(a => a.kind), ['answer']);
  assert.equal(humanActions(s, 'ASSUMPTIONS')[0].kind, 'edit');
  assert.match(humanActions(s, 'ASSUMPTIONS')[0].html, /GPU 수 <s>32장<\/s> → <b>64장<\/b>/);
  assert.deepEqual(humanActions(s, 'REVIEW').map(a => a.text), ['전력 단가 — 진행 사유: 별첨 확인']);  // 자동 '참고 확인'은 뺀다
  const html = renderReviewLog(s);
  assert.equal((html.match(/class="ca-log-step"/g) || []).length, 4);  // 대기 단계는 넣지 않는다
  assert.match(html, /담당자 수정 1/);
  assert.match(html, /연 1\.8억 원 &lt;입력&gt;/);  // 답변은 이스케이프
  assert.doesNotMatch(html, /숨김/);  // 승인 검토의 details는 위쪽 확인할 점 표와 겹치므로 뺀다
  assert.match(html, /에이전트 판단 요약/);
  assert.equal(renderReviewLog({}), '');
});
