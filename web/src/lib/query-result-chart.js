const PANEL_SERIES = 4,
  WIDE_SERIES = 8,
  BAR_ROWS = 12;
const COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `var(--qrc-series-${i})`); // 순서 고정, 순환하지 않음
const LABEL = {
  provider_name: '사업자',
  model_name: '모델',
  region_code: '리전',
  country_code: '국가',
  gpu_count: 'GPU 수',
  contract_type: '계약',
  commitment_months: '약정 개월',
  payment_option: '선결제',
  system_type: '구성',
  collected_date_kst: '수집일',
  collected_at: '수집 시각',
  last_seen_date: '마지막 확인일',
  effective_usd_gpu_hour: 'GPU·시간당 가격(USD)',
  nominal_usd_gpu_hour: 'GPU·시간당 표시가(USD)',
  effective_krw_gpu_hour: 'GPU·시간당 가격(원)',
  last_effective_usd_gpu_hour: '마지막 가격(USD)',
  discount_rate: '할인율',
};

// 집계 SQL이 붙이는 열 이름(min_usd_gpu_hour, avg_effective_usd, offers …)도 사람 말로
const AGG = {
  min: '최저',
  max: '최고',
  avg: '평균',
  mean: '평균',
  median: '중앙',
  last: '마지막',
  latest: '최근',
  first: '처음',
  sum: '합계',
  total: '합계',
};
const COUNT = {
  offers: '상품 수',
  offer_count: '상품 수',
  count: '건수',
  cnt: '건수',
  n: '건수',
  changes: '변동 건수',
  providers: '사업자 수',
  models: '모델 수',
  regions: '리전 수',
};

function labelOf(col) {
  const c = String(col).toLowerCase();
  if (LABEL[c]) return LABEL[c];
  if (COUNT[c]) return COUNT[c];
  const m = c.match(/^(min|max|avg|mean|median|last|latest|first|sum|total)_(.+)$/);
  const agg = m ? AGG[m[1]] : '',
    base = m ? m[2] : c;
  const cur = /usd/.test(base) ? 'USD' : /krw/.test(base) ? '원' : '';
  if (cur && /(price|usd|krw)/.test(base)) {
    // 가격 열: 'GPU·시간당 최저가(USD)'
    const what = agg
      ? agg === '마지막' || agg === '최근' || agg === '처음'
        ? `${agg} 가격`
        : agg === '합계'
          ? '합계'
          : `${agg}가`
      : '가격';
    return `${/gpu_hour|gpu_hr|per_hour|hourly/.test(base) ? 'GPU·시간당 ' : ''}${what}(${cur})`;
  }
  if (agg && (LABEL[base] || COUNT[base])) return `${agg} ${LABEL[base] || COUNT[base]}`;
  if (/_(count|cnt)$/.test(c)) {
    const k = c.replace(/_(count|cnt)$/, '');
    return COUNT[k + 's'] || `${LABEL[k] || LABEL[k + '_name'] || LABEL[k + '_code'] || k.replace(/_/g, ' ')} 수`;
  }
  return (agg ? agg + ' ' : '') + base.replace(/_/g, ' ');
}

// 글자 폭 어림 (SVG 라벨 칸 폭을 정하려고). 브라우저면 실제 글꼴로 잰다.
let ctx2d = null;
function textW(s, px, weight = 400) {
  s = String(s ?? '');
  try {
    ctx2d ||= typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    if (ctx2d) {
      ctx2d.font = `${weight} ${px}px "Pretendard Variable", Pretendard, system-ui, sans-serif`;
      return ctx2d.measureText(s).width;
    }
  } catch (_) {
    /* 어림으로 */
  }
  return [...s].reduce((w, ch) => w + (/[가-힣]/.test(ch) ? 0.95 : /[A-Z0-9$]/.test(ch) ? 0.64 : 0.54) * px, 0);
}
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dayOf = (v) => v.slice(0, 10);
const md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;

function fmt(v, c) {
  if (Array.isArray(v)) return v.join(', ');
  if (!isNum(v)) return v ?? '';
  if (/usd/i.test(c)) return '$' + v.toFixed(2);
  if (/krw/i.test(c)) return Math.round(v).toLocaleString('ko-KR') + '원';
  return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
}
const money = (v, c) =>
  !isNum(v)
    ? '—'
    : /usd/i.test(c)
      ? '$' + v.toFixed(2)
      : /krw/i.test(c)
        ? Math.round(v).toLocaleString('ko-KR') + '원'
        : fmt(v, c);

/** result 이벤트 → { columns, rows: [{열: 값}] }. 같은 이름의 열은 뒤에 번호를 붙인다. */
function toRecords(result) {
  if (!result || !Array.isArray(result.columns) || !Array.isArray(result.rows)) return null;
  const seen = Object.create(null);
  const columns = result.columns.map((c) => {
    seen[c] = (seen[c] || 0) + 1;
    return seen[c] > 1 ? `${c}_${seen[c]}` : String(c);
  });
  const rows = result.rows.map((r) =>
    Object.fromEntries(columns.map((c, i) => [c, Array.isArray(r) ? r[i] : r?.[result.columns[i]]])),
  );
  return { columns, rows, truncated: Boolean(result.truncated) };
}

/** 그래프 계획. compact=패널. answerHasTable이면 표만 되는 경우 다시 그리지 않는다(답변에 이미 표가 있음). */
function plan(columns, rows, { compact = true, answerHasTable = false } = {}) {
  if (!rows || rows.length <= 1) return { type: 'none' }; // 한 줄 집계는 문장으로 충분
  const kind = (c) =>
    rows.some((r) => isNum(r[c])) && rows.every((r) => r[c] == null || isNum(r[c]))
      ? 'num'
      : rows.some((r) => isDate(r[c])) && rows.every((r) => r[c] == null || isDate(r[c]))
        ? 'date'
        : 'text';
  const k = Object.fromEntries(columns.map((c) => [c, kind(c)]));
  const dates = columns.filter((c) => k[c] === 'date'),
    nums = columns.filter((c) => k[c] === 'num'),
    texts = columns.filter((c) => k[c] === 'text');
  if (dates.length === 1 && nums.length === 1 && texts.length <= 1) {
    const series = texts[0] ? [...new Set(rows.map((r) => String(r[texts[0]])))] : [labelOf(nums[0])];
    if (series.length <= (compact ? PANEL_SERIES : WIDE_SERIES))
      return { type: 'line', x: dates[0], y: nums[0], s: texts[0], series };
    if (compact && series.length <= WIDE_SERIES) {
      return {
        type: 'summary',
        x: dates[0],
        y: nums[0],
        s: texts[0],
        why: `${series.length}개라 패널에서는 요약만 · '크게'에서 그래프`,
      };
    }
  }
  if (texts.length === 1 && !dates.length && nums.length >= 1 && rows.length <= BAR_ROWS) {
    return { type: 'bar', x: texts[0], y: nums[0], extra: nums.slice(1) };
  }
  if (answerHasTable) return { type: 'none' };
  return {
    type: 'table',
    why:
      texts.length > 1
        ? '기준이 되는 글자 열이 여러 개라 표로 보여 줌'
        : nums.length > 1
          ? '단위가 다른 숫자 열이 여러 개라 표로 보여 줌'
          : '표로 보여 줌',
  };
}

/** 계열이 많을 때 패널용 요약: 계열별 마지막 값과 기간 중 최저~최고 (마지막 값 순) */
function summaryRows(p, rows) {
  const by = Object.create(null);
  rows.forEach((r) => (by[String(r[p.s])] ||= []).push(r));
  return Object.entries(by)
    .map(([name, v]) => {
      v.sort((a, b) => (a[p.x] < b[p.x] ? -1 : 1));
      const ys = v.map((r) => r[p.y]).filter(isNum);
      return {
        name,
        last: ys[ys.length - 1],
        lo: ys.length ? Math.min(...ys) : null,
        hi: ys.length ? Math.max(...ys) : null,
      };
    })
    .sort((a, b) => a.last - b.last);
}

/** 1·2·2.5·5×10ⁿ 중 n칸 안팎이 되는 눈금 간격 */
function niceStep(span, n) {
  const raw = span / n || 1,
    mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((f) => f * mag).find((v) => v >= raw);
}
const tickText = (v, step, c) =>
  /usd/i.test(c) ? '$' + v.toFixed(Number.isInteger(step) ? 0 : step < 1 ? 2 : 1) : fmt(v, c);

const seriesColor = (i) => COLORS[i];
function titleOf(p) {
  if (p.type === 'bar') return `${labelOf(p.x)}별 ${labelOf(p.y)}`;
  if (p.type === 'line' || p.type === 'summary') return `${labelOf(p.y)} 추이`;
  return '조회 결과';
}

function chartCard(result, answerText = '') {
  const records = toRecords(result);
  if (!records) return null;
  const { columns, rows, truncated } = records;
  const compact = plan(columns, rows, { answerHasTable: /^\s*\|.*\|/m.test(answerText) });
  if (compact.type === 'none') return null;
  const wide = plan(columns, rows, { compact: false });
  const subtitle =
    (compact.type === 'bar' ? `${rows.length}개 · 낮은 순` : `${rows.length}행`) + (truncated ? ' (앞 100행까지)' : '');
  return { records, compact, wide, title: titleOf(compact), subtitle };
}

const dayTime = (day) => Date.parse(day + 'T00:00:00Z');
function lineLayout(p, rows, compact, width) {
  const W = Math.max(260, Math.round(width || (compact ? 360 : 820)));
  const H = compact ? 170 : 300;
  const m = compact ? { l: 40, r: 8, t: 8, b: 22 } : { l: 52, r: 110, t: 10, b: 28 };
  const points = rows.filter((r) => isDate(r[p.x]) && isNum(r[p.y]) && Number.isFinite(dayTime(dayOf(r[p.x]))));
  if (!points.length) return null;
  const days = [...new Set(points.map((r) => dayOf(r[p.x])))].sort();
  const firstDay = days[0],
    lastDay = days.at(-1);
  const x0 = dayTime(firstDay),
    x1 = Math.max(x0 + 864e5, dayTime(lastDay));
  const ys = points.map((r) => r[p.y]);
  const smallest = Math.min(...ys),
    largest = Math.max(...ys);
  const step = niceStep(largest - smallest, compact ? 3 : 4);
  const lo = Math.floor(smallest / step) * step;
  const top = Math.ceil(largest / step) * step;
  const hi = top === largest ? top + step : top;
  const X = (d) => m.l + ((dayTime(d) - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => m.t + ((hi - v) / (hi - lo)) * (H - m.t - m.b);
  const yTicks = [];
  for (let i = 0; i <= Math.round((hi - lo) / step); i++) {
    const value = lo + i * step;
    yTicks.push({ y: Y(value), text: tickText(value, step, p.y) });
  }
  const candidates = [firstDay];
  for (let date = new Date(x0); date.getTime() <= dayTime(lastDay); ) {
    date.setUTCMonth(date.getUTCMonth() + 1, 1);
    if (date.getTime() < dayTime(lastDay)) candidates.push(date.toISOString().slice(0, 10));
  }
  const gap = compact ? 60 : 70;
  const ticks = [];
  for (const day of candidates) {
    if (!ticks.length || X(day) - X(ticks.at(-1)) >= gap) ticks.push(day);
  }
  if (ticks.at(-1) !== lastDay) {
    if (X(lastDay) - X(ticks.at(-1)) < gap) ticks.pop();
    ticks.push(lastDay);
  }
  const xTicks = ticks.map((day, i) => ({
    x: X(day),
    text: md(day),
    anchor: ticks.length === 1 ? 'middle' : i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle',
  }));
  const lines = p.series.map((name, i) => {
    const series = points.filter((r) => !p.s || String(r[p.s]) === name).sort((a, b) => a[p.x].localeCompare(b[p.x]));
    const samples = series.map((r) => ({ day: dayOf(r[p.x]), value: r[p.y] }));
    const path = samples.map(({ day, value }, i) => (i ? `H${X(day)}V${Y(value)}` : `M${X(day)},${Y(value)}`)).join('');
    const value = samples.at(-1)?.value;
    return {
      name,
      color: seriesColor(i),
      samples,
      d: path ? path + 'H' + X(lastDay) : '',
      y: value == null ? null : Y(value),
      value,
      label: money(value, p.y),
    };
  });
  const labels = lines
    .filter((l) => l.d)
    .map((l) => ({ y: l.y, text: l.name + ' ' + l.label }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 14);
  return { W, H, m, X, x0, x1, days, yTicks, xTicks, lines, labels, endX: X(lastDay) };
}

function lineHover(layout, sx, yColumn) {
  const { W, m, days, X, x0, x1, lines } = layout;
  if (sx < m.l || sx > W - m.r) return null;
  const time = x0 + ((sx - m.l) / (W - m.l - m.r)) * (x1 - x0);
  const day = days.reduce((best, d) => (Math.abs(dayTime(d) - time) < Math.abs(dayTime(best) - time) ? d : best));
  const values = lines
    .flatMap((line) => {
      const point = line.samples.findLast((p) => p.day <= day);
      return point
        ? [{ label: line.name, color: line.color, value: point.value, text: money(point.value, yColumn) }]
        : [];
    })
    .sort((a, b) => a.value - b.value);
  return { x: X(day), title: md(day), values };
}

function barLayout(p, rows, compact, width) {
  const data = rows.filter((r) => isNum(r[p.y])).sort((a, b) => a[p.y] - b[p.y]);
  const W = Math.max(260, Math.round(width || (compact ? 360 : 820)));
  const fs = compact ? 12 : 13,
    row = compact ? 26 : 32,
    barHeight = compact ? 12 : 16;
  const maxLabel = Math.ceil(W * (compact ? 0.36 : 0.3));
  const names = data.map((r) => {
    const name = String(r[p.x] ?? '');
    if (textW(name, fs) <= maxLabel) return name;
    let s = name;
    while (s.length > 1 && textW(s + '…', fs) > maxLabel) s = s.slice(0, -1);
    return s + '…';
  });
  const left = Math.min(maxLabel, Math.ceil(Math.max(24, ...names.map((s) => textW(s, fs))))) + 12;
  const values = data.map((r) => money(r[p.y], p.y));
  const right = Math.ceil(Math.max(30, ...values.map((v) => textW(v, fs, 600)))) + 10;
  const max = Math.max(0, ...data.map((r) => r[p.y])) || 1;
  const bars = data.map((r, i) => {
    const top = 4 + i * row,
      y = top + (row - barHeight) / 2;
    const width = Math.max(3, (Math.max(0, r[p.y]) / max) * (W - left - right));
    const radius = Math.min(4, width / 2, barHeight / 2);
    const d = `M${left},${y}h${width - radius}a${radius},${radius} 0 0 1 ${radius},${radius}v${barHeight - 2 * radius}a${radius},${radius} 0 0 1 ${-radius},${radius}h${-(width - radius)}z`;
    const tooltip = {
      title: r[p.x],
      values: [p.y, ...p.extra].map((c) => ({ label: labelOf(c), text: fmt(r[c], c) })),
    };
    return {
      name: names[i],
      text: values[i],
      d,
      min: r[p.y] === data[0][p.y],
      top,
      center: y + barHeight / 2,
      labelX: left + width + 8,
      tooltip,
    };
  });
  return { W, H: 4 + data.length * row + 6, row, bars, left };
}
export {
  toRecords,
  plan,
  summaryRows,
  labelOf,
  niceStep,
  fmt,
  money,
  isNum,
  titleOf,
  chartCard,
  lineLayout,
  lineHover,
  barLayout,
  seriesColor,
};
