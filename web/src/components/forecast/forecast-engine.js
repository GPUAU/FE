import { irr } from '../../lib/v02-calculations.js';
import { F60, PRESETS, SUCCESSOR, SEED } from './forecast-data.js';
export const money = (n) => '$' + n.toFixed(2);
export const pct = (n) => Math.round(n * 100) + '%';
export const mil = (n) => (n < 0 ? '−' : '') + '$' + (Math.abs(n) / 1e6).toFixed(2) + 'M';
const pp = pct;
export const usdW = (v) => {
  const a = Math.abs(v);
  return a >= 1e8
    ? `${(a / 1e8).toFixed(1)}억 달러`
    : a >= 1e4
      ? `${Math.round(a / 1e4).toLocaleString()}만 달러`
      : `${Math.round(a).toLocaleString()}달러`;
};

const pad = (n) => String(n).padStart(2, '0');
export const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
export const ym = (o) => {
  const n = now.getFullYear() * 12 + now.getMonth() + o;
  return `${Math.floor(n / 12)}.${pad((n % 12) + 1)}`;
};
export const today = `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}`;
export const pctIrr = (v) =>
  v == null ? '산출 불가' : v <= -0.999 ? '−100% 이하' : `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`;
export const med = (a) => {
  const v = a.map((x) => x[1]).sort((x, y) => x - y),
    m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
export const q = (arr, p) => {
  const a = [...arr].sort((x, y) => x - y),
    i = (a.length - 1) * p,
    lo = Math.floor(i);
  return a[lo] + (a[Math.min(lo + 1, a.length - 1)] - a[lo]) * (i - lo);
};
export const rank = (p) => `상위 ${Math.min(99, Math.max(1, 100 - Math.round(p * 100)))}%`; // 비싼 순: 상위 50% 이내 = 중앙값 이상
// 매출 증감은 부호 대신 ▲/▼ 증감 기호로(마이너스가 손실처럼 읽히지 않게)
export const dw = (v) => `${v < 0 ? '▼' : '▲'} ${mil(Math.abs(v))}`;
export const verdictOf = (p) =>
  p >= 0.75
    ? { k: 'strong', b: '고정가 매우 유리', t: '지금 단가로 묶는 편이 훨씬 유리합니다' }
    : p >= 0.5
      ? { k: 'go', b: '고정가 유리', t: '향후 예상 시세보다 높은 단가입니다' }
      : { k: 'nogo', b: '고정가 불리', t: '향후 예상 시세보다 낮아 묶을 실익이 적습니다' };
export const termPrices = (pts, months) =>
  months === 36
    ? pts
    : pts.map(([name, v, , original, term]) => [name, term === 60 ? original : +(v * F60).toFixed(2)]);
export const termsBase = (tier, months) => med(termPrices(tier.pts, months));
export function analyze(ctx, ACC) {
  const {
    M,
    YR,
    BASE,
    GPUS,
    UTIL,
    HOURS,
    CONTRACT,
    IRR_IN,
    MODEL,
    MD,
    TIERS,
    TIME_TRI,
    SIZE_TRI,
    UP_TRI,
    P_UP,
    P_NONE,
    PRESET,
    FX,
    fxRate,
    fxNote,
  } = ctx;
  const SIM = ACC?.sim,
    termPts = (pts) => termPrices(pts, M);
  const riseG = () => UP_TRI[2],
    irrOn = () => IRR_IN.inv != null && IRR_IN.opex != null && IRR_IN.tgt != null;
  const irrOf = (flows) => {
    const r = irr(flows);
    return r && Number.isFinite(r.value) ? r.value : null;
  };
  function irrFixed() {
    const hY = 8760 * UTIL * GPUS,
      flows = [-IRR_IN.inv];
    for (let y = 1; y <= YR; y++) flows.push(CONTRACT * hY - IRR_IN.opex + (y === YR ? IRR_IN.salv : 0));
    return irrOf(flows);
  }
  // 목표 IRR을 맞추는 최저 판매가: 백엔드 IrrCashFlow.minimumPrice와 같은 식
  function irrMinPrice() {
    const r = IRR_IN.tgt,
      n = YR,
      hY = 8760 * UTIL * GPUS;
    let g = 1,
      w = 1;
    for (let y = 1; y < n; y++) {
      g *= 1 + r;
      w += g;
    }
    g *= 1 + r;
    return Math.max(0, IRR_IN.inv * g + IRR_IN.opex * w - IRR_IN.salv) / (hY * w);
  }
  function irrMarket() {
    if (!irrOn() || !ACC?.paths?.length) return null;
    const k = 730 * UTIL * GPUS,
      vals = ACC.paths.map((p) => {
        const flows = [-IRR_IN.inv];
        for (let y = 1; y <= YR; y++) {
          let rev = 0;
          for (let m = 12 * (y - 1) + 1; m <= 12 * y; m++) rev += p[m] * k;
          flows.push(rev - IRR_IN.opex + (y === YR ? IRR_IN.salv : 0));
        }
        const v = irrOf(flows);
        return v == null ? -1 : v;
      });
    return {
      p10: q(vals, 0.1),
      p50: q(vals, 0.5),
      p90: q(vals, 0.9),
      hit: vals.filter((v) => v >= IRR_IN.tgt).length / vals.length,
    };
  }
  function flipPoint() {
    if (!SIM || !ACC?.paths?.length) return null;
    const C = CONTRACT;
    let nd = 0,
      ndLow = 0,
      d = 0,
      dLow = 0;
    ACC.paths.forEach((pr, i) => {
      let a = 0;
      for (let m = 1; m <= M; m++) a += pr[m];
      a /= M;
      const low = a < C;
      if (ACC.times[i] > M) {
        nd++;
        if (low) ndLow++;
      } else {
        d++;
        if (low) dLow++;
      }
    });
    if (!nd || !d) return null;
    const a = dLow / d,
      b = ndLow / nd,
      at = (x) => (x <= b ? null : (a - x) / (a - b)); // pos(p)=(1−p)·a+p·b
    return {
      a,
      b,
      flip: a < 0.5 ? 0 : b >= 0.5 ? null : at(0.5),
      strong: a < 0.75 ? 0 : b >= 0.75 ? null : at(0.75),
    };
  }
  // 3개월에 걸쳐 오른 뒤(백엔드 선상승과 같은 방식) 계약 끝까지 그 수준을 유지
  const risePath = () =>
    [...Array(M + 1).keys()].map((m) => +(BASE * (1 + (riseG() * Math.min(m, 3)) / 3)).toFixed(4));
  function riseStats() {
    const pth = risePath();
    let g = 0;
    for (let m = 1; m <= M; m++) g += (CONTRACT - pth[m]) * HOURS;
    let mk = null;
    if (irrOn()) {
      const k = 730 * UTIL * GPUS,
        fl = [-IRR_IN.inv];
      for (let y = 1; y <= YR; y++) {
        let rev = 0;
        for (let m = 12 * (y - 1) + 1; m <= 12 * y; m++) rev += pth[m] * k;
        fl.push(rev - IRR_IN.opex + (y === YR ? IRR_IN.salv : 0));
      }
      mk = irrOf(fl);
    }
    const cross = pth.findIndex((v, m) => m > 0 && v > CONTRACT);
    return {
      end: pth[M],
      gain: g,
      cross: cross > 0 ? cross : null,
      irrMarket: mk,
      irrFixed: irrOn() ? irrFixed() : null,
    };
  }
  function flipCond() {
    const iv = CONTRACT,
      B = BASE,
      C = iv > 0 ? iv : CONTRACT,
      s = SIZE_TRI[1],
      T = TIME_TRI[1],
      r = 1 - C / B;
    const tail = '이때의 차이는 두 판매 방식의 매출 차이이며, 계약의 흑자·적자는 원가를 반영해 별도로 판단합니다.';
    const gap = Math.abs(r) * 100,
      lead =
        gap < 1
          ? `제안가(${money(C)})는 현재 시세와 거의 같습니다(차이 1% 미만).`
          : `제안가(${money(C)})는 현재 시세(${money(B)})보다 약 ${Math.round(gap)}% ${r < 0 ? '높습니다' : '낮습니다'}.`;
    if (r <= 0)
      return {
        k: 'safe',
        t: '시세만 안 오르면 유리',
        d: `${lead} 시장가격이 오르지만 않으면 언제·얼마나 하락하든, 계약 기간 전체로 볼 때 고정가 계약의 매출이 시장가로 판매했을 때보다 높습니다. 시장가격이 오르면 시장가로 판매했을 때 더 높은 매출을 올릴 수 있습니다. ${tail}`,
      };
    const tS = M * (1 - r / s);
    if (tS <= 0)
      return {
        k: 'warn',
        t: '지금 바로 하락해도 불리',
        d: `${lead} 시장가격이 지금 바로 ${pct(s)} 하락해도, 계약 기간 전체로 볼 때 시장가로 판매했을 때의 매출이 더 높습니다. 제안가가 예상 하락 폭보다 많이 낮다는 뜻입니다. ${tail}`,
      };
    const tm = Math.floor(tS);
    return {
      k: tm < T ? 'warn' : 'ok',
      t: `${tm}개월 안에 하락해야 유리`,
      tm,
      d: `${lead} 시장가격이 ${tm}개월(${ym(tm)}) 안에 ${pct(s)} 하락하면, 계약 기간 전체로 볼 때 고정가 계약의 매출이 시장가로 판매했을 때보다 높습니다. 하락 시점이 ${tm}개월보다 늦으면 시장가로 판매했을 때 더 높은 매출을 올릴 수 있습니다. ${tail}`,
    };
  }
  function presetNote() {
    const p = PRESETS[PRESET],
      head = `신모델(${SUCCESSOR[MODEL] || '후속 모델'})이 출시·공급되면서 ${MODEL} 가격이 내려가는 시점입니다.`;
    return p
      ? `${head} ${p.t[1]}개월 뒤를 고르면 인하가 딱 ${p.t[1]}개월 뒤에만 온다고 보지 않고, 빠르면 ${p.t[0]}개월·늦으면 ${p.t[2]}개월 뒤에 오는 경우까지 골고루 따져 봅니다(${p.t[1]}개월 무렵이 가장 많음). 계약 기간 내내 인하가 없는 경우도 100번 중 ${Math.round(p.none * 100)}번꼴로 넣어 봅니다.`
      : `${head} 지금은 '가격 변동 가정'에서 직접 넣은 값으로 계산합니다.`;
  }
  function presetHelp() {
    const p = PRESETS[PRESET];
    if (!p) return '고급 설정에서 직접 넣은 값으로 계산합니다.';
    const succ = MODEL === 'B300' ? '베라루빈' : '후속 모델';
    const why = {
      fast: `${succ} 선주문 물량이 예정대로 풀리는 경우`,
      base:
        MODEL === 'B300'
          ? '베라루빈 온디맨드 0개·선주문 10개인 지금 판매 단계 기준'
          : 'B300·베라루빈 근거로 잡은 기본값',
      slow: `${succ} 공급이 밀리는 경우`,
    }[PRESET];
    return `${why} · 인하 시점 ${p.t[0]}~${p.t[2]}개월(유력 ${p.t[1]}개월) · 계약 기간 안에 인하 없음 ${pct(p.none)}`;
  }
  function nextStep(p, price) {
    const g = guard(price);
    if (p < 0.5) return '제안가를 높이거나 계약 기간 조정을 검토하세요.';
    if (g.t === '최고가보다 비쌈') return '다만 다른 사업자 최고가보다 비싸 고객 설득 근거가 필요합니다.';
    if (p >= 0.75)
      return g.t === '최저가보다 저렴'
        ? '다른 사업자 최저가보다도 낮아 제안가를 올릴 여지가 있습니다.'
        : '다른 사업자 견적 범위 안이라 계약 진행을 권장합니다.';
    return '진행 가능하나, 협상 여력이 있으면 소폭 상향을 검토하세요.';
  }
  // 보조 체크: 우리 체급(GPUaaS) 현재 견적 범위 대비 제안가
  function guard(price) {
    const pts = termPts(TIERS[0].pts)
        .map(([n, v]) => [n, v])
        .sort((a, b) => a[1] - b[1]),
      lo = pts[0],
      hi = pts[pts.length - 1],
      md = med(termPts(TIERS[0].pts)),
      d = price / md - 1,
      where = `네오클라우드 ${pts.length}곳이 ${money(lo[1])}~${money(hi[1])}에 제공 중`,
      vsMd =
        Math.abs(d) < 0.005
          ? `제안가가 중앙값 ${money(md)}과 같음`
          : `제안가가 중앙값 ${money(md)}보다 ${Math.abs(Math.round(d * 100))}% ${d > 0 ? '비쌈' : '저렴'}`;
    if (price > hi[1])
      return {
        k: 'warn',
        t: '최고가보다 비쌈',
        s: `${where} · 최고가 ${hi[0]} ${money(hi[1])}보다 높아 고객 설득 근거가 필요합니다`,
      };
    if (price < lo[1])
      return {
        k: 'warn',
        t: '최저가보다 저렴',
        s: `${where} · 최저가 ${lo[0]} ${money(lo[1])}보다 낮아 과도한 할인인지 확인하세요`,
      };
    return { k: 'ok', t: '견적 범위 안', s: `${where} · ${vsMd}` };
  }
  function summary() {
    const C = CONTRACT,
      n = SIM.n.toLocaleString(),
      pts = termPts(TIERS[0].pts)
        .map((q) => q[1])
        .sort((a, b) => a - b),
      lo = pts[0],
      hi = pts[pts.length - 1],
      md = med(termPts(TIERS[0].pts)),
      d = C / md - 1;
    const rec =
      SIM.win >= 0.75
        ? '추진할 만합니다'
        : SIM.win >= 0.5
          ? '추진할 수 있지만, 불리해지는 경우를 함께 검토해야 합니다'
          : '그대로 추진하기 어렵습니다. 제안가를 다시 검토하세요';
    const inR = C >= lo - 1e-9 && C <= hi + 1e-9,
      medTxt =
        Math.abs(d) < 0.005
          ? '중앙값과 같습니다'
          : `중앙값보다 ${pp(Math.abs(d))} ${d > 0 ? '높습니다' : '낮습니다'}`;
    const L = [
      `${MODEL} ${YR}년 고정가 검토 — ${money(C)}/GPU·시간`,
      `현재 가정에서는 ${MODEL} ${YR}년 계약을 ${money(C)}/GPU·시간에 ${rec}. 제안가는 ${TIERS[0].name} ${pts.length}곳의 비교 단가 범위인 ${money(lo)}~${money(hi)} ${inR ? '안에 있고' : '밖에 있고'}, ${medTxt}. 향후 ${M}개월을 시뮬레이션한 결과, ${n}개 시나리오 중 ${pct(SIM.win)}에서 고정가 계약의 매출이 시장가 판매보다 높았습니다.`,
      `${YR}년 누적 매출 비교`,
      `GPU ${GPUS}장을 **가동률 ${Math.round(UTIL * 100)}%**로 ${M}개월간 판매한다고 가정하면, 고정가 계약의 매출은 중앙값 기준으로 시장가 판매보다 ${usdW(SIM.g50)} ${SIM.g50 >= 0 ? '높았습니다' : '낮았습니다'}. 고정가에 가장 불리한 10%의 시나리오에서는 ${SIM.g10 < 0 ? `약 ${usdW(SIM.g10)} 이상 낮았습니다` : `그래도 약 ${usdW(SIM.g10)} 이상 높았습니다`}.`,
      `시나리오별 ${M}개월 평균 시장가의 중앙값은 ${money(SIM.avg50)}/GPU·시간이었고, 가운데 80%는 ${money(SIM.avg10)}~${money(SIM.avg90)}에 분포했습니다.`,
      '고정가 계약이 불리해지는 조건',
    ];
    const f = flipPoint(),
      rs = riseStats(),
      up = Math.round(riseG() * 100);
    L.push(
      `${M}개월 평균 시장가가 ${money(C)}을 넘으면 시장가 판매의 매출이 더 높습니다. 예를 들어 시장가가 ${up}% 오른 뒤 계약 종료까지 그 수준을 유지하면, 고정가 계약의 매출은 시장가 판매보다 ${usdW(rs.gain)} ${rs.gain < 0 ? '낮아집니다' : '높습니다'}.`,
    );
    if (f)
      L.push(
        `기본 계산은 **계약 기간 중 가격 인하가 없을 확률을 ${pp(P_NONE)}**로 둡니다. ${f.flip === 0 ? '이 확률과 관계없이, 인하가 있는 시나리오에서도 고정가 계약의 매출이 더 낮습니다.' : f.flip == null ? '이 확률을 100%까지 높여도 모델의 판정은 바뀌지 않습니다.' : `다른 조건을 그대로 두고 이 확률만 높이면, ${pp(f.flip)}를 넘는 구간에서 모델의 판정이 고정가에 불리한 쪽으로 바뀝니다.`}`,
      );
    if (irrOn()) {
      const fx = irrFixed(),
        mk = irrMarket(),
        mp = irrMinPrice();
      L.push(
        '수익성 및 목표 IRR 달성 여부',
        `초기 투자금 ${usdW(IRR_IN.inv)}, 연 운영비 ${usdW(IRR_IN.opex)}, 잔존가치 ${usdW(IRR_IN.salv)}를 적용하면, **${money(C)} 고정가 계약의 ${YR}년 IRR은 ${pctIrr(fx)}**로 목표 **${pctIrr(IRR_IN.tgt)}**를 ${fx != null && fx >= IRR_IN.tgt ? '넘습니다' : '밑돕니다'}.${mk ? ` 시장가 판매의 IRR 중앙값은 **${pctIrr(mk.p50)}**였고, 목표를 달성한 시나리오는 **${pct(mk.hit)}**였습니다.` : ''}${mp != null ? ` 같은 비용 가정에서 목표 IRR을 충족하는 최저 제안가는 ${money(mp)}/GPU·시간입니다.` : ''}`,
      );
    }
    L.push(
      `계산 가정 — 계약 중 인하가 없을 확률 ${pp(P_NONE)}, 인하 시점 ${TIME_TRI[0]}~${TIME_TRI[2]}개월(가장 유력한 시점 ${TIME_TRI[1]}개월), 인하 폭 ${Math.round(SIZE_TRI[0] * 100)}~${pct(SIZE_TRI[2])}, 인하 전 상승 확률 ${pct(P_UP)}(가장 유력한 상승 폭 ${pct(UP_TRI[1])}, 최대 ${pct(UP_TRI[2])}). 시나리오 ${n}개, 시드 ${SEED}.`,
      `자료 출처 — GetDeploying 공개 가격 집계(${MD.asOf}) 및 GPU rental price history(CC BY 4.0), NVIDIA 공개 사양, AWS 가격 인하 공지(2025년 6월).${FX && fxRate() != null ? ` ${fxNote()}` : ''}`,
    );
    return L.join('\n');
  }

  return {
    irrOn,
    irrFixed,
    irrMarket,
    irrMinPrice,
    flipCond,
    flipPoint,
    riseStats,
    risePath,
    presetHelp,
    presetNote,
    guard,
    nextStep,
    summary,
  };
}
const CHUNK_MIN = 100;
export const chunkPlan = (n) => {
  const f = [0.02, 0.08, 0.2, 0.3, 0.4],
    plan = f.map((x) => Math.round(n * x));
  plan[plan.length - 1] += n - plan.reduce((a, b) => a + b, 0);
  const out = [];
  let carry = 0;
  for (const k of plan) {
    const v = k + carry;
    if (v < CHUNK_MIN) {
      carry = v;
      continue;
    }
    out.push(v);
    carry = 0;
  }
  if (carry) {
    if (out.length) out[out.length - 1] += carry;
    else out.push(carry);
  }
  return out;
};
export function stats(ACC, { M, YR, CONTRACT }) {
  const n = ACC.gains.length;
  if (!n) return null;
  const band = (k) =>
    [...Array(M + 1).keys()].map((m) =>
      q(
        ACC.paths.map((p) => p[m]),
        k,
      ),
    );
  const mean = (p, a, b) => {
    let x = 0;
    for (let m = a; m <= b; m++) x += p[m];
    return x / (b - a + 1);
  };
  const avg = ACC.paths.map((p) => mean(p, 1, M));
  const pos = avg.filter((v) => v < CONTRACT).length / n;
  const years = [...Array(YR).keys()].map((y) => {
    const w = ACC.paths.map((p) => mean(p, y * 12 + 1, y * 12 + 12));
    return {
      y: y + 1,
      p10: q(w, 0.1),
      p50: q(w, 0.5),
      p90: q(w, 0.9),
      pos: w.filter((v) => v < CONTRACT).length / n,
    };
  });
  return {
    n,
    avg10: q(avg, 0.1),
    avg50: q(avg, 0.5),
    avg90: q(avg, 0.9),
    pos,
    years,
    p10: band(0.1),
    p50: band(0.5),
    p90: band(0.9),
    win: ACC.gains.filter((g) => g > 0).length / n,
    g10: q(ACC.gains, 0.1),
    g50: q(ACC.gains, 0.5),
    g90: q(ACC.gains, 0.9),
    t50: ((a) => (a.length ? q(a, 0.5) : M))(ACC.times.filter((x) => x < 99)),
  };
}
export async function simulate(ctx, signal, onChunk) {
  const { BASE, M, MODEL, SIZE_TRI, TIME_TRI, P_UP, UP_TRI, P_NONE, CONTRACT, HOURS, N } = ctx;
  const acc = { paths: [], gains: [], times: [] };
  let seed = SEED;
  for (const n of chunkPlan(N)) {
    const body = {
      basePrice: +BASE.toFixed(4),
      termMonths: M,
      nPaths: n,
      seed: seed++,
      dropMonthTri: TIME_TRI,
      dropSizeTri: SIZE_TRI,
      riseProbability: P_UP,
      riseSizeTri: UP_TRI,
      noDropProbability: P_NONE,
      volatilityScale: 0.5,
    };
    if (ctx.backend.supportsModel) body.model = MODEL;
    const request = () =>
      fetch('/api/v1/contract-price-scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    let response = await request();
    if (response.status === 400 && body.model) {
      delete body.model;
      response = await request();
      if (response.ok) ctx.backend.supportsModel = false;
    }
    if ([403, 404].includes(response.status))
      throw Error('현재 Spring 서버에서 시장 단가 시나리오 API를 사용할 수 없습니다.');
    if (response.status === 429) throw Error('다른 시뮬레이션이 계산 중입니다. 잠시 후 다시 실행하세요.');
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.isSuccess || !Array.isArray(payload.result?.paths)) {
      const reasons = (payload?.errors || []).map((e) => e.reason).filter(Boolean);
      throw Error(reasons.join(' · ') || payload?.message || '시나리오 계산에 실패했습니다.');
    }
    signal.throwIfAborted();
    const { paths, metadata } = payload.result;
    if (paths.length !== n || paths.some((p) => p.prices?.length !== M + 1 || !p.prices.every(Number.isFinite)))
      throw Error('시나리오 응답의 경로 수 또는 월별 단가를 확인할 수 없습니다.');
    for (const path of paths) {
      acc.paths.push(path.prices);
      acc.gains.push(path.prices.slice(1).reduce((sum, v) => sum + (CONTRACT - v) * HOURS, 0));
      acc.times.push(path.dropMonth ?? 99);
    }
    acc.metadata = metadata;
    if (onChunk || acc.paths.length === N) acc.sim = stats(acc, ctx);
    onChunk?.({ ...acc });
  }
  return acc;
}
