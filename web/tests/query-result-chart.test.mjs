import test from 'node:test';
import assert from 'node:assert/strict';

// 기존 static/query-result-chart.js 테스트를 lib/query-result-chart.js 에 맞춰 옮겼다.
import * as chart from '../src/lib/query-result-chart.js';
import * as queryAgent from '../src/lib/query-agent.js';
const load = () => ({ GpuResultChart: chart });

// query-agent result 이벤트 모양 (rows는 배열, 날짜는 isoformat, 숫자는 float)
const trend = {
  type: 'result', columns: ['collected_date_kst', 'provider_name', 'effective_usd_gpu_hour'], row_count: 6, truncated: false,
  rows: [['2026-11-01', 'Hyperstack', 2.5], ['2026-11-01', 'Verda', 3.49], ['2026-11-10', 'Verda', 4.13],
    ['2026-11-01', 'Nebius', 3.85], ['2026-11-20', 'Nebius', 4.5], ['2026-11-28', 'Verda', 5.24]]
};
const byProvider = {
  type: 'result', columns: ['provider_name', 'min_usd', 'offers'], row_count: 3, truncated: false,
  rows: [['Azure', 12.29, 24], ['Hyperstack', 2.5, 11], ['AWS', 6.88, 5]]
};

test('result rows (arrays) become records; duplicate column names get a suffix', () => {
  const { GpuResultChart: C } = load();
  const rec = C.toRecords({ columns: ['a', 'a', 'b'], rows: [[1, 2, 'x']] });
  assert.deepEqual(Array.from(rec.columns), ['a', 'a_2', 'b']);
  assert.deepEqual({ ...rec.rows[0] }, { a: 1, a_2: 2, b: 'x' });
  assert.equal(C.toRecords(null), null);
});

test('chart choice follows the shape of the result, not an LLM', () => {
  const { GpuResultChart: C } = load();
  const r = res => C.toRecords(res);
  const t = r(trend);
  const line = C.plan(t.columns, t.rows);
  assert.equal(line.type, 'line');
  assert.deepEqual(Array.from(line.series), ['Hyperstack', 'Verda', 'Nebius']);
  const b = r(byProvider);
  assert.equal(C.plan(b.columns, b.rows).type, 'bar');
  // 한 줄 집계(변동 건수·최대 변동)는 그래프 없이 문장으로
  const one = r({ columns: ['changes', 'max_usd'], rows: [[36, 0.8]] });
  assert.equal(C.plan(one.columns, one.rows).type, 'none');
  // 기준 글자 열이 여러 개면 표, 답변에 이미 표가 있으면 다시 그리지 않음
  const multi = r({ columns: ['provider_name', 'region_code', 'gpu_count', 'effective_usd_gpu_hour'], rows: [['AWS', 'us-east-1', 8, 6.88], ['Azure', 'eastus', 8, 12.29]] });
  assert.equal(C.plan(multi.columns, multi.rows).type, 'table');
  assert.equal(C.plan(multi.columns, multi.rows, { answerHasTable: true }).type, 'none');
});

test('panel limits lines to 4 series: 5~8 become a summary (wide view still draws lines)', () => {
  const { GpuResultChart: C } = load();
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const rows = names.flatMap((n, i) => [['2026-11-01', n, 2 + i], ['2026-11-20', n, 2.5 + i]]);
  const rec = C.toRecords({ columns: ['collected_date_kst', 'provider_name', 'effective_usd_gpu_hour'], rows });
  assert.equal(C.plan(rec.columns, rec.rows).type, 'summary');
  assert.equal(C.plan(rec.columns, rec.rows, { compact: false }).type, 'line');
  const s = C.summaryRows({ x: 'collected_date_kst', y: 'effective_usd_gpu_hour', s: 'provider_name' }, rec.rows);
  assert.equal(s[0].name, 'A');
  assert.deepEqual([s[0].last, s[0].lo, s[0].hi], [2.5, 2, 2.5]);
});

test('the chart card describes the compact and expanded views and suppresses empty results', () => {
  const card = chart.chartCard(trend, 'Hyperstack이 가장 쌉니다.');
  assert.equal(card.title, 'GPU·시간당 가격(USD) 추이');
  assert.equal(card.compact.type, 'line');
  assert.equal(card.wide.type, 'line');
  assert.equal(chart.chartCard({ columns: ['changes'], rows: [[36]] }), null);
  assert.equal(chart.chartCard(undefined), null);
});

test('reactive line charts retain stepped paths, last values, and per-day hover', () => {
  const { compact, records } = chart.chartCard(trend);
  const layout = chart.lineLayout(compact, records.rows, true, 400);
  assert.match(layout.lines[1].d, /^M.*H.*V/);
  const point = chart.lineHover(layout, layout.X('2026-11-20'), compact.y);
  assert.equal(point.title, '11월 20일');
  assert.deepEqual(point.values.map(v => v.text), ['$2.50', '$4.13', '$4.50']);
  assert.equal(chart.lineHover(layout, 0, compact.y), null);
});

test('reactive bar charts retain ascending order, minimum emphasis and all hover measures', () => {
  const { compact, records } = chart.chartCard(byProvider);
  const { bars } = chart.barLayout(compact, records.rows, true, 400);
  assert.deepEqual(bars.map(bar => bar.name), ['Hyperstack', 'AWS', 'Azure']);
  assert.equal(bars[0].min, true);
  assert.equal(bars[0].tooltip.values[1].text, '11');
});

test('aggregate column names read as words, not raw SQL names', () => {
  const { GpuResultChart: C } = load();
  assert.equal(C.labelOf('min_usd_gpu_hour'), 'GPU·시간당 최저가(USD)');
  assert.equal(C.labelOf('avg_effective_usd_gpu_hour'), 'GPU·시간당 평균가(USD)');
  assert.equal(C.labelOf('max_krw_gpu_hour'), 'GPU·시간당 최고가(원)');
  assert.equal(C.labelOf('min_usd'), '최저가(USD)');
  assert.equal(C.labelOf('offers'), '상품 수');
  assert.equal(C.labelOf('provider_count'), '사업자 수');
  assert.equal(C.labelOf('effective_usd_gpu_hour'), 'GPU·시간당 가격(USD)');
  assert.match(C.chartCard({ columns: ['provider_name', 'min_usd_gpu_hour'], rows: [['AWS', 17.8], ['Verda', 13.05]] }).title, /사업자별 GPU·시간당 최저가\(USD\)/);
});

test('nice tick steps', () => {
  const { GpuResultChart: C } = load();
  assert.equal(C.niceStep(12.29, 3), 5);
  assert.equal(C.niceStep(2.74, 3), 1);
  assert.equal(C.niceStep(10, 4), 2.5);
});

function sseResponse(events) {
  const bytes = new TextEncoder().encode(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  let i = 0;
  return { ok: true, status: 200, body: { getReader: () => ({ async read() {
    if (i >= bytes.length) return { done: true, value: undefined };
    const value = bytes.slice(i, i + 11); i += 11; return { done: false, value };
  } }) }, async json() { return null; } };
}

test('query-agent ask keeps the result event for the chart', async () => {
  const stream = [{ type: 'start', thread_id: 't1' }, trend, { type: 'token', text: 'Hyperstack이 가장 쌉니다.' },
    { type: 'done', route: 'sql', answer: 'Hyperstack이 가장 쌉니다.' }];
  const out = await queryAgent.ask('q', null, {}, async () => sseResponse(stream));
  assert.equal(out.result.columns.length, 3);
});
