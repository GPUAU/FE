import { MODELS, F60, TERM } from './forecast-data.js';
import { q } from './forecast-engine.js';
const pad = (n) => String(n).padStart(2, '0');
const HIST_DAYS = 120,
  HIST_WEEKS = 12,
  HIST_MIN_PROVIDERS = 3;
const weekStart = (d) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
};
async function getJson(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw Error(String(r.status));
  const j = await r.json();
  if (j && j.isSuccess === false) throw Error(j.message || 'fail');
  return j.result ?? j;
}
export async function loadHistory(modelName, term, signal) {
  const mdl = MODELS[modelName];
  const HIST = { pts: [], providers: [], teamProviders: [], status: 'empty' };
  try {
    const cat = await getJson('/api/v1/catalog', signal);
    const model = (cat.models || []).find((m) => String(m.name).toUpperCase() === modelName);
    if (!model) throw Error('no-model');
    const to = new Date(Date.now() + 864e5),
      from = new Date(to - HIST_DAYS * 864e5),
      iso = (d) => d.toISOString().slice(0, 10) + 'T00:00:00Z';
    const series = [];
    let cursor = null;
    for (let page = 0; page < 10; page++) {
      const qs = new URLSearchParams({ modelId: model.id, from: iso(from), to: iso(to), limit: '100' });
      if (cursor) qs.set('cursor', cursor);
      const res = await getJson('/api/v1/market/price-histories?' + qs, signal);
      series.push(...(res.series || []));
      cursor = res.nextCursor;
      if (!cursor) break;
    }
    const weeks = new Map(),
      used = new Set(),
      provs = new Set();
    for (const sr of series) {
      const c = Number(sr.commitmentMonths);
      if (!(c > 0) || !(c in TERM)) continue;
      const f = TERM[c] * (term === 60 ? F60 : 1);
      const byWeek = new Map();
      for (const pt of sr.points || []) {
        const v = Number(pt.effectiveUsdGpuHour);
        if (pt.status !== 'OK' || !(v > 0)) continue;
        const w = weekStart(new Date(pt.collectedAt)).getTime();
        (byWeek.get(w) || byWeek.set(w, []).get(w)).push(v * f);
      }
      for (const [w, vs] of byWeek) {
        (weeks.get(w) || weeks.set(w, []).get(w)).push(vs.reduce((a, b) => a + b, 0) / vs.length);
        used.add(sr.offerId);
        provs.add(sr.providerName);
      }
    }
    const pts = [...weeks.entries()]
      .sort((a, b) => a[0] - b[0])
      .slice(-HIST_WEEKS)
      .map(([w, vs]) => {
        const d = new Date(w);
        return {
          label: `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`,
          v: +q(vs, 0.5).toFixed(4),
          n: vs.length,
        };
      });
    Object.assign(HIST, {
      pts,
      offers: used.size,
      providers: [...provs],
      teamProviders: [...provs],
      status: !pts.length ? 'empty' : provs.size < HIST_MIN_PROVIDERS ? 'thin' : 'ok',
      from: iso(from).slice(0, 10),
      to: iso(to).slice(0, 10),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    Object.assign(HIST, { pts: [], offers: 0, providers: [], teamProviders: [], status: 'error' });
  }
  if (HIST.status !== 'ok') {
    HIST.reason = HIST.status;
    HIST.status = 'public';
    HIST.pts = mdl.hist
      .slice(-HIST_WEEKS)
      .map(([date, v, n]) => ({
        label: date.replaceAll('-', '.'),
        v: +(v * (term === 60 ? F60 : 1)).toFixed(4),
        n,
      }));
  }
  return HIST;
}
