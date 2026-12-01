/* query-agent 답변의 조회 결과(result 이벤트: columns·rows)를 그래프로.
   LLM을 부르지 않고 열 모양만 보고 고른다: 날짜+숫자(+사업자) → 계단형 선, 글자+숫자 → 가로 막대, 그 밖 → 표, 한 줄 → 없음.
   패널(폭 ~360px)용으로 작게 그리고, '크게'를 누르면 넓은 창에서 다시 그린다. 외부 라이브러리 없이 SVG. */
(function (root) {
  'use strict';

  const PANEL_SERIES = 4, WIDE_SERIES = 8, BAR_ROWS = 12;
  const COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map(i => `var(--qrc-series-${i})`);  // 순서 고정, 순환하지 않음
  const LABEL = {
    provider_name: '사업자', model_name: '모델', region_code: '리전', country_code: '국가', gpu_count: 'GPU 수',
    contract_type: '계약', commitment_months: '약정 개월', payment_option: '선결제', system_type: '구성',
    collected_date_kst: '수집일', collected_at: '수집 시각', last_seen_date: '마지막 확인일',
    effective_usd_gpu_hour: 'GPU·시간당 가격(USD)', nominal_usd_gpu_hour: 'GPU·시간당 표시가(USD)',
    effective_krw_gpu_hour: 'GPU·시간당 가격(원)', last_effective_usd_gpu_hour: '마지막 가격(USD)', discount_rate: '할인율'
  };

  // 집계 SQL이 붙이는 열 이름(min_usd_gpu_hour, avg_effective_usd, offers …)도 사람 말로
  const AGG = { min: '최저', max: '최고', avg: '평균', mean: '평균', median: '중앙', last: '마지막', latest: '최근', first: '처음', sum: '합계', total: '합계' };
  const COUNT = { offers: '상품 수', offer_count: '상품 수', count: '건수', cnt: '건수', n: '건수', changes: '변동 건수', providers: '사업자 수', models: '모델 수', regions: '리전 수' };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function labelOf(col) {
    const c = String(col).toLowerCase();
    if (LABEL[c]) return LABEL[c];
    if (COUNT[c]) return COUNT[c];
    const m = c.match(/^(min|max|avg|mean|median|last|latest|first|sum|total)_(.+)$/);
    const agg = m ? AGG[m[1]] : '', base = m ? m[2] : c;
    const cur = /usd/.test(base) ? 'USD' : /krw/.test(base) ? '원' : '';
    if (cur && /(price|usd|krw)/.test(base)) {  // 가격 열: 'GPU·시간당 최저가(USD)'
      const what = agg ? (agg === '마지막' || agg === '최근' || agg === '처음' ? `${agg} 가격` : agg === '합계' ? '합계' : `${agg}가`) : '가격';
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
      if (ctx2d) { ctx2d.font = `${weight} ${px}px "Pretendard Variable", Pretendard, system-ui, sans-serif`; return ctx2d.measureText(s).width; }
    } catch (_) { /* 어림으로 */ }
    return [...s].reduce((w, ch) => w + (/[가-힣]/.test(ch) ? 0.95 : /[A-Z0-9$]/.test(ch) ? 0.64 : 0.54) * px, 0);
  }
  const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v);
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const dayOf = v => v.slice(0, 10);
  const md = d => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;

  function fmt(v, c) {
    if (Array.isArray(v)) return v.join(', ');
    if (!isNum(v)) return v ?? '';
    if (/usd/i.test(c)) return '$' + v.toFixed(2);
    if (/krw/i.test(c)) return Math.round(v).toLocaleString('ko-KR') + '원';
    return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }
  const money = (v, c) => /usd/i.test(c) ? '$' + v.toFixed(2) : /krw/i.test(c) ? Math.round(v).toLocaleString('ko-KR') + '원' : fmt(v, c);

  /** result 이벤트 → { columns, rows: [{열: 값}] }. 같은 이름의 열은 뒤에 번호를 붙인다. */
  function toRecords(result) {
    if (!result || !Array.isArray(result.columns) || !Array.isArray(result.rows)) return null;
    const seen = {};
    const columns = result.columns.map(c => { seen[c] = (seen[c] || 0) + 1; return seen[c] > 1 ? `${c}_${seen[c]}` : String(c); });
    const rows = result.rows.map(r => Object.fromEntries(columns.map((c, i) => [c, Array.isArray(r) ? r[i] : r?.[result.columns[i]]])));
    return { columns, rows, truncated: Boolean(result.truncated) };
  }

  /** 그래프 계획. compact=패널. answerHasTable이면 표만 되는 경우 다시 그리지 않는다(답변에 이미 표가 있음). */
  function plan(columns, rows, { compact = true, answerHasTable = false } = {}) {
    if (!rows || rows.length <= 1) return { type: 'none' };  // 한 줄 집계는 문장으로 충분
    const kind = c => rows.every(r => r[c] == null || isNum(r[c])) ? 'num'
      : rows.every(r => r[c] == null || isDate(r[c])) ? 'date' : 'text';
    const k = Object.fromEntries(columns.map(c => [c, kind(c)]));
    const dates = columns.filter(c => k[c] === 'date'), nums = columns.filter(c => k[c] === 'num'), texts = columns.filter(c => k[c] === 'text');
    if (dates.length === 1 && nums.length === 1 && texts.length <= 1) {
      const series = texts[0] ? [...new Set(rows.map(r => String(r[texts[0]])))] : [labelOf(nums[0])];
      if (series.length <= (compact ? PANEL_SERIES : WIDE_SERIES)) return { type: 'line', x: dates[0], y: nums[0], s: texts[0], series };
      if (compact && series.length <= WIDE_SERIES) {
        return { type: 'summary', x: dates[0], y: nums[0], s: texts[0], why: `${series.length}개라 패널에서는 요약만 · '크게'에서 그래프` };
      }
    }
    if (texts.length === 1 && !dates.length && nums.length >= 1 && rows.length <= BAR_ROWS) {
      return { type: 'bar', x: texts[0], y: nums[0], extra: nums.slice(1) };
    }
    if (answerHasTable) return { type: 'none' };
    return { type: 'table', why: texts.length > 1 ? '기준이 되는 글자 열이 여러 개라 표로 보여 줌' : nums.length > 1 ? '단위가 다른 숫자 열이 여러 개라 표로 보여 줌' : '표로 보여 줌' };
  }

  /** 계열이 많을 때 패널용 요약: 계열별 마지막 값과 기간 중 최저~최고 (마지막 값 순) */
  function summaryRows(p, rows) {
    const by = {};
    rows.forEach(r => (by[String(r[p.s])] ||= []).push(r));
    return Object.entries(by).map(([name, v]) => {
      v.sort((a, b) => a[p.x] < b[p.x] ? -1 : 1);
      const ys = v.map(r => r[p.y]).filter(isNum);
      return { name, last: ys[ys.length - 1], lo: Math.min(...ys), hi: Math.max(...ys) };
    }).sort((a, b) => a.last - b.last);
  }

  function tableHtml(columns, rows) {
    const n = c => rows.every(r => r[c] == null || isNum(r[c]));
    return `<div class="tw"><table><thead><tr>${columns.map(c => `<th class="${n(c) ? 'n' : ''}">${esc(labelOf(c))}</th>`).join('')}</tr></thead><tbody>` +
      rows.map(r => `<tr>${columns.map(c => `<td class="${n(c) ? 'n' : ''}">${esc(fmt(r[c], c))}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
  }

  function summaryHtml(p, rows) {
    const list = summaryRows(p, rows);
    return `<div class="tw"><table><thead><tr><th>${esc(labelOf(p.s))}</th><th class="n">마지막</th><th class="n">기간 최저~최고</th></tr></thead><tbody>` +
      list.map(o => `<tr><td>${esc(o.name)}</td><td class="n">${esc(money(o.last, p.y))}</td><td class="n">${esc(money(o.lo, p.y))}~${esc(money(o.hi, p.y))}</td></tr>`).join('') +
      '</tbody></table></div>';
  }

  /** 1·2·2.5·5×10ⁿ 중 n칸 안팎이 되는 눈금 간격 */
  function niceStep(span, n) {
    const raw = span / n || 1, mag = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map(f => f * mag).find(v => v >= raw);
  }
  const tickText = (v, step, c) => /usd/i.test(c) ? '$' + v.toFixed(Number.isInteger(step) ? 0 : step < 1 ? 2 : 1) : fmt(v, c);

  // ------------------------------------------------------------------ 그리기 (SVG 문자열)
  function lineSvg(p, rows, compact, width) {
    const W = Math.max(260, Math.round(width || (compact ? 360 : 820))), H = compact ? 170 : 300, m = compact ? { l: 40, r: 8, t: 8, b: 22 } : { l: 52, r: 110, t: 10, b: 28 };
    const pts = rows.filter(r => isDate(r[p.x]) && isNum(r[p.y]));
    const days = [...new Set(pts.map(r => dayOf(r[p.x])))].sort(), last = days[days.length - 1];
    const t = d => Date.parse(d + 'T00:00:00Z'), x0 = t(days[0]), x1 = t(last) === x0 ? x0 + 864e5 : t(last);
    const ys = pts.map(r => r[p.y]), nY = compact ? 3 : 4, step = niceStep(Math.max(...ys) - Math.min(...ys), nY);
    const lo = Math.max(0, Math.floor(Math.min(...ys) / step) * step), top = Math.ceil(Math.max(...ys) / step) * step;
    const hi = top === Math.max(...ys) ? top + step : top;
    const X = d => m.l + (t(d) - x0) / (x1 - x0) * (W - m.l - m.r), Y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    const bySeries = p.series.map(s => pts.filter(r => (p.s ? String(r[p.s]) : p.series[0]) === s).sort((a, b) => a[p.x] < b[p.x] ? -1 : 1));
    let g = '<g class="qrc-grid">';
    for (let v = lo; v <= hi + 1e-9; v += step) {
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="qrc-tick" x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${esc(tickText(v, step, p.y))}</text>`;
    }
    g += '</g>';
    const gap = compact ? 60 : 70, cand = [days[0]];
    for (let d = new Date(t(days[0])); d.getTime() <= t(last); d.setUTCDate(d.getUTCDate() + 1)) {
      if (d.getUTCDate() === 1) cand.push(d.toISOString().slice(0, 10));  // UTC 기준 날짜끼리 계산하므로 하루 밀리지 않는다
    }
    cand.push(last);
    const ticks = [];
    cand.forEach(d => { if (!ticks.length || X(d) - X(ticks[ticks.length - 1]) >= gap) ticks.push(d); });
    if (ticks[ticks.length - 1] !== last) { if (X(last) - X(ticks[ticks.length - 1]) < gap) ticks.pop(); ticks.push(last); }
    g += ticks.map((d, i) => `<text class="qrc-tick" x="${X(d)}" y="${H - 6}" text-anchor="${ticks.length > 1 && i === 0 ? 'start' : i === ticks.length - 1 && ticks.length > 1 ? 'end' : 'middle'}">${md(d)}</text>`).join('');
    // 계단형: 가격은 바뀔 때까지 그대로 → 다음 관측까지 수평, 마지막 관측 뒤는 마지막 날까지
    const lines = bySeries.map((s, i) => {
      if (!s.length) return '';
      let d = '';
      s.forEach((r, j) => { const x = X(dayOf(r[p.x])), y = Y(r[p.y]); d += j ? `H${x}V${y}` : `M${x},${y}`; });
      d += `H${X(last)}`;
      return `<path d="${d}" fill="none" stroke="${COLORS[i]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
        `<circle cx="${X(last)}" cy="${Y(s[s.length - 1][p.y])}" r="${compact ? 3.5 : 4}" fill="${COLORS[i]}" stroke="var(--qrc-surface)" stroke-width="2"/>`;
    }).join('');
    let labels = '';
    if (!compact) {  // 넓은 화면에서는 선 끝에 이름과 마지막 값
      const ends = bySeries.map((s, i) => s.length ? { i, v: s[s.length - 1][p.y], y: Y(s[s.length - 1][p.y]) } : null).filter(Boolean).sort((a, b) => a.y - b.y);
      for (let j = 1; j < ends.length; j++) if (ends[j].y - ends[j - 1].y < 14) ends[j].y = ends[j - 1].y + 14;
      labels = ends.map(e => `<text class="qrc-dlabel" x="${X(last) + 9}" y="${e.y + 4}">${esc(p.series[e.i])} ${esc(money(e.v, p.y))}</text>`).join('');
    }
    const lastOf = i => bySeries[i].length ? bySeries[i][bySeries[i].length - 1][p.y] : null;
    const legend = p.series.length > 1 || compact
      ? `<div class="qrc-legend">${p.series.map((s, i) => `<span><i style="background:${COLORS[i]}"></i>${esc(s)}${compact && lastOf(i) != null ? `<b>${esc(money(lastOf(i), p.y))}</b>` : ''}</span>`).join('')}</div>` : '';
    return { html: `${legend}<div class="qrc-chart"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(labelOf(p.y))} 추이">${g}${lines}${labels}` +
      `<line class="qrc-xh" y1="${m.t}" y2="${H - m.b}" style="display:none"/><rect class="qrc-hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/></svg></div>`,
      hover: { kind: 'line', W, m, days, t, x0, x1, X, bySeries, p } };
  }

  function barSvg(p, rows, compact, width) {
    // 실제 픽셀 폭으로 그린다 (viewBox를 늘리면 글자·막대가 함께 커져 뭉툭해진다)
    const data = rows.filter(r => isNum(r[p.y])).sort((a, b) => a[p.y] - b[p.y]);
    const W = Math.max(260, Math.round(width || (compact ? 360 : 820))), fs = compact ? 12 : 13;
    const row = compact ? 26 : 32, bh = compact ? 12 : 16, t = 4;
    const names = data.map(r => String(r[p.x] ?? ''));
    const maxLabel = Math.ceil(W * (compact ? 0.36 : 0.3));
    const fit = name => {  // 라벨 칸에 들어가게: 넘치면 끝을 줄이고, 전체 이름은 툴팁·표에
      if (textW(name, fs) <= maxLabel) return name;
      let s = name;
      while (s.length > 1 && textW(s + '…', fs) > maxLabel) s = s.slice(0, -1);
      return s + '…';
    };
    const shown = names.map(fit);
    const l = Math.min(maxLabel, Math.ceil(Math.max(...shown.map(s => textW(s, fs)), 24))) + 12;
    const vals = data.map(r => money(r[p.y], p.y));
    const r_ = Math.ceil(Math.max(...vals.map(v => textW(v, fs, 600)), 30)) + 10;
    const H = t + data.length * row + 6;
    const max = Math.max(...data.map(r => r[p.y]), 0) || 1;
    const X = v => l + Math.max(0, v) / max * (W - l - r_);
    const minV = data.length ? data[0][p.y] : null;
    const bars = data.map((r, i) => {
      const y = t + i * row + (row - bh) / 2, w = Math.max(X(r[p.y]) - l, 3), rr = Math.min(4, w / 2, bh / 2);
      const cls = r[p.y] === minV ? 'qrc-bar is-min' : 'qrc-bar';
      return `<g class="${cls}" data-i="${i}"><text class="qrc-dlabel" x="${l - 10}" y="${y + bh / 2}" dominant-baseline="central" text-anchor="end">${esc(shown[i])}</text>` +
        `<path d="M${l},${y}h${w - rr}a${rr},${rr} 0 0 1 ${rr},${rr}v${bh - 2 * rr}a${rr},${rr} 0 0 1 ${-rr},${rr}h${-(w - rr)}z" fill="${COLORS[0]}"/>` +
        `<text class="qrc-vlabel" x="${l + w + 8}" y="${y + bh / 2}" dominant-baseline="central">${esc(vals[i])}</text>` +
        `<rect x="0" y="${t + i * row}" width="${W}" height="${row}" fill="transparent"/></g>`;
    }).join('');
    return { html: `<div class="qrc-chart"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(labelOf(p.x))}별 ${esc(labelOf(p.y))}">${bars}` +
      `<line class="qrc-base" x1="${l}" x2="${l}" y1="${t}" y2="${H - 6}"/></svg></div>`,
      hover: { kind: 'bar', data, p } };
  }

  const titleOf = p => p.type === 'bar' ? `${labelOf(p.x)}별 ${labelOf(p.y)}` : p.type === 'line' || p.type === 'summary' ? `${labelOf(p.y)} 추이` : '조회 결과';

  /** 답변 카드에 넣을 HTML. 그릴 게 없으면 ''. 그린 뒤 wire(카드)로 이벤트를 붙인다. */
  function render(result, { answerText = '' } = {}) {
    const rec = toRecords(result);
    if (!rec) return '';
    const p = plan(rec.columns, rec.rows, { compact: true, answerHasTable: /^\s*\|.*\|/m.test(answerText) });
    if (p.type === 'none') return '';
    const id = 'qrc' + Math.random().toString(36).slice(2, 9);
    store.set(id, { rec, p });
    const sub = (p.type === 'bar' ? `${rec.rows.length}개 · 낮은 순` : `${rec.rows.length}행`) + (rec.truncated ? ' (앞 100행까지)' : '');
    const body = p.type === 'table' ? tableHtml(rec.columns, rec.rows) : p.type === 'summary' ? summaryHtml(p, rec.rows) : '';
    const canToggle = p.type === 'line' || p.type === 'bar';
    return `<div class="qrc" data-qrc="${id}"><div class="qrc-top"><div><div class="qrc-title">${esc(titleOf(p))}</div><div class="qrc-sub">${esc(sub)}</div></div>` +
      `<div class="qrc-btns">${canToggle ? '<button type="button" data-qrc-table aria-pressed="false">표</button>' : ''}<button type="button" data-qrc-big>크게</button></div></div>` +
      `<div class="qrc-viz"></div><div class="qrc-tbl"${canToggle ? ' hidden' : ''}>${body || tableHtml(rec.columns, rec.rows)}</div>` +
      (p.why ? `<p class="qrc-why">${esc(p.why)}</p>` : '') + '</div>';
  }

  const store = new Map();  // 카드 id → 결과 (크게 보기·표 전환에 쓴다)

  /** render로 넣은 블록에 그래프를 그리고 버튼·툴팁을 붙인다. */
  function wire(container) {
    container?.querySelectorAll?.('.qrc[data-qrc]:not([data-qrc-wired])').forEach(el => {
      const item = store.get(el.dataset.qrc);
      if (!item) return;
      el.dataset.qrcWired = '1';
      const viz = el.querySelector('.qrc-viz');
      draw(viz, item.p, item.rec.rows, true);
      el.querySelector('[data-qrc-big]')?.addEventListener('click', () => openWide(item));
      const tb = el.querySelector('[data-qrc-table]');
      tb?.addEventListener('click', () => {
        const tbl = el.querySelector('.qrc-tbl'), on = tbl.hidden;
        tbl.hidden = !on; viz.hidden = on; tb.setAttribute('aria-pressed', String(on)); tb.textContent = on ? '그래프' : '표';
      });
    });
  }

  function draw(host, p, rows, compact) {
    if (p.type !== 'line' && p.type !== 'bar') { host.innerHTML = ''; return; }
    const width = host.clientWidth || host.parentElement?.clientWidth || 0;
    const out = p.type === 'line' ? lineSvg(p, rows, compact, width) : barSvg(p, rows, compact, width);
    host.innerHTML = out.html;
    bindHover(host, out.hover);
  }

  // ------------------------------------------------------------------ 툴팁·크게 보기
  let tip = null;
  function showTip(box, x, y, html) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'qrc-tip'; document.body.appendChild(tip); }
    tip.innerHTML = html; tip.style.display = 'block';
    const b = box.getBoundingClientRect(), w = tip.offsetWidth;
    let left = b.left + x + 12;
    if (left + w > window.innerWidth - 8) left = b.left + x - w - 12;
    tip.style.left = Math.max(8, left) + 'px'; tip.style.top = (b.top + y - 8) + 'px';
  }
  const hideTip = () => { if (tip) tip.style.display = 'none'; };

  function bindHover(host, h) {
    const svg = host.querySelector('svg'), box = host.querySelector('.qrc-chart');
    if (!svg || !h) return;
    if (h.kind === 'line') {
      const xh = svg.querySelector('.qrc-xh'), { W, m, days, t, x0, x1, X, bySeries, p } = h;
      svg.addEventListener('mousemove', ev => {
        const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) / r.width * W;
        if (sx < m.l || sx > W - m.r) { hideTip(); xh.style.display = 'none'; return; }
        const tt = x0 + (sx - m.l) / (W - m.l - m.r) * (x1 - x0);
        const day = days.reduce((a, d) => Math.abs(t(d) - tt) < Math.abs(t(a) - tt) ? d : a, days[0]);
        xh.setAttribute('x1', X(day)); xh.setAttribute('x2', X(day)); xh.style.display = '';
        const vals = bySeries.map((s, i) => { const prev = s.filter(q => dayOf(q[p.x]) <= day).pop(); return prev ? { i, v: prev[p.y] } : null; })
          .filter(Boolean).sort((a, b) => a.v - b.v);
        showTip(box, X(day) / W * r.width, ev.clientY - r.top, `<b>${md(day)}</b>` +
          vals.map(o => `<div><i style="background:${COLORS[o.i]}"></i>${esc(p.series[o.i])}<span>${esc(money(o.v, p.y))}</span></div>`).join(''));
      });
      svg.addEventListener('mouseleave', () => { hideTip(); xh.style.display = 'none'; });
    } else {
      const { data, p } = h;
      svg.querySelectorAll('.qrc-bar').forEach(el => {
        el.addEventListener('mousemove', ev => {
          const r = data[+el.dataset.i], b = svg.getBoundingClientRect();
          showTip(box, ev.clientX - b.left, ev.clientY - b.top, `<b>${esc(r[p.x])}</b><div>${esc(labelOf(p.y))}<span>${esc(money(r[p.y], p.y))}</span></div>` +
            p.extra.map(c => `<div>${esc(labelOf(c))}<span>${esc(fmt(r[c], c))}</span></div>`).join(''));
        });
        el.addEventListener('mouseleave', hideTip);
      });
    }
  }

  let dialog = null, opener = null;
  function openWide(item) {
    if (!dialog) {
      dialog = document.createElement('div');
      dialog.className = 'qrc-modal';
      dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'qrcModalTitle');
      dialog.innerHTML = '<div class="qrc-box"><header><b id="qrcModalTitle"></b><button type="button" data-qrc-close>닫기</button></header><div class="qrc-modal-body"></div></div>';
      document.body.appendChild(dialog);
      const close = () => { dialog.classList.remove('on'); hideTip(); opener?.focus?.(); };
      dialog.querySelector('[data-qrc-close]').addEventListener('click', close);
      dialog.addEventListener('click', e => { if (e.target === dialog) close(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && dialog.classList.contains('on')) close(); });
    }
    opener = document.activeElement;
    const { rec } = item, wide = plan(rec.columns, rec.rows, { compact: false });
    dialog.querySelector('#qrcModalTitle').textContent = titleOf(wide.type === 'table' ? item.p : wide);
    const body = dialog.querySelector('.qrc-modal-body');
    body.innerHTML = '<div class="qrc-viz"></div>' +
      `<details${wide.type === 'table' ? ' open' : ''}><summary>표로 보기 · ${rec.rows.length}행</summary>${tableHtml(rec.columns, rec.rows)}</details>`;
    dialog.classList.add('on');  // 창이 보인 뒤에 그려야 실제 폭을 잴 수 있다
    draw(body.querySelector('.qrc-viz'), wide, rec.rows, false);
    dialog.querySelector('[data-qrc-close]').focus();
  }

  root.GpuResultChart = { toRecords, plan, summaryRows, render, wire, labelOf, niceStep };
})(typeof window !== 'undefined' ? window : globalThis);
