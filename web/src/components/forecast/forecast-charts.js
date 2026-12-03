import { Chart } from '../../lib/chart.js';
import { money, ym, today, mil, dw } from './forecast-engine.js';
export function drawChart(canvas, kind, ctx, ACC, HIST, onDivide) {
  const { M, YR, BASE, CONTRACT, N, MODEL, SIZE_TRI, UP_TRI } = ctx;
  const HLO = M === 60 ? -4e6 : -2e6,
    HHI = M === 60 ? 7e6 : 4e6,
    HB = 30,
    HW = (HHI - HLO) / HB;
  const SIM = ACC?.sim,
    FONT = getComputedStyle(canvas).fontFamily || 'sans-serif';
  const smil = (v) => (v > 0 ? '+' : '') + mil(v),
    riseG = () => UP_TRI[2];
  const risePath = () =>
    [...Array(M + 1).keys()].map((m) => +(BASE * (1 + (riseG() * Math.min(m, 3)) / 3)).toFixed(4));
  function yRange() {
    const vs = [CONTRACT, ...risePath(), ...HIST.pts.map((p) => p.v)];
    if (SIM) {
      vs.push(...SIM.p10.slice(1), ...SIM.p90.slice(1));
    } else vs.push(BASE * (1 - SIZE_TRI[2]));
    return { min: Math.max(0, Math.floor(Math.min(...vs) - 0.2)), max: Math.ceil(Math.max(...vs) + 0.2) };
  }
  // 오른쪽 끝에 선 이름과 마지막 값을 바로 붙여 범례를 오가지 않게 한다
  const endLabels = {
    id: 'endLabels',
    afterDatasetsDraw(ch) {
      const { ctx, chartArea: a, scales } = ch,
        ds = ch.data.datasets,
        L = [];
      const add = (i, t, c, dash) => {
        const d = ds[i]?.data;
        if (!d) return;
        const v = d[d.length - 1];
        if (v == null) return;
        L.push({ y0: scales.y.getPixelForValue(v), y: scales.y.getPixelForValue(v), t, v, c, dash });
      };
      add(4, '최악의 경우', '#c98a2e', [1, 3]);
      add(3, '제안가', '#262d38', [4, 3]);
      add(2, '시장가 중앙값', '#e0153a', null);
      L.sort((p, q) => p.y - q.y);
      for (let k = 1; k < L.length; k++) if (L[k].y - L[k - 1].y < 30) L[k].y = L[k - 1].y + 30;
      ctx.save();
      ctx.textBaseline = 'middle';
      L.forEach((l) => {
        const x = a.right + 10;
        ctx.strokeStyle = l.c;
        ctx.lineWidth = 2;
        ctx.setLineDash(l.dash || []);
        ctx.beginPath();
        ctx.moveTo(x, l.y - 7);
        ctx.lineTo(x + 10, l.y - 7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#8a94a3';
        ctx.font = '11px ' + FONT;
        ctx.fillText(l.t, x + 15, l.y - 7);
        ctx.fillStyle = '#3c4655';
        ctx.font = '600 13px ' + FONT;
        ctx.fillText(money(l.v), x + 15, l.y + 8);
      });
      ctx.restore();
    },
  };
  const H = HIST.pts,
    HO = H.length,
    offs = [...H.map((_, i) => i - HO), ...Array(M + 1).keys()];
  const labels = [...H.map((p) => p.label), ...[...Array(M + 1).keys()].map((o) => (o === 0 ? today : ym(o)))];

  const divider = {
    id: 'd',
    afterDraw(ch) {
      onDivide(HO ? ch.scales.x.getPixelForValue(HO) : 0);
    },
    beforeDatasetsDraw(ch) {
      const { ctx, chartArea: a, scales } = ch,
        xt = scales.x.getPixelForValue(HO);
      ctx.save();
      ctx.font = '11px ' + FONT;
      if (HO) {
        ctx.fillStyle = '#fafbfd';
        ctx.fillRect(a.left, a.top, xt - a.left, a.bottom - a.top);
        ctx.fillStyle = '#8a94a3';
        ctx.fillText(HIST.status === 'public' ? '공개 시세 이력' : '수집 이력', a.left + 8, a.top + 14);
      }
      ctx.strokeStyle = '#c3c9d2';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xt + 0.5, a.top);
      ctx.lineTo(xt + 0.5, a.bottom);
      ctx.stroke();
      ctx.fillStyle = '#3c4655';
      ctx.font = '600 11px ' + FONT;
      ctx.fillText('오늘', xt + 6, a.top + 14);
      if (SIM && SIM.n === N) {
        const xs = scales.x.getPixelForValue(Math.round(SIM.t50) + HO);
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = '#c3c9d2';
        ctx.beginPath();
        ctx.moveTo(xs + 0.5, a.top + 22);
        ctx.lineTo(xs + 0.5, a.bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#8a94a3';
        ctx.font = '11px ' + FONT;
        ctx.fillText(
          `${MODEL === 'B300' ? '베라루빈 공급 시점' : '가격 인하 시점'}(중앙값) ${ym(Math.round(SIM.t50))}`,
          xs + 6,
          a.top + 14,
        );
      }
      ctx.restore();
    },
  };
  const ticks = new Map([
    [0, '오늘'],
    [12, '1년 뒤'],
    [24, '2년 뒤'],
    [36, '3년 뒤'],
    [48, '4년 뒤'],
    [60, '5년 뒤'],
  ]);
  const E = offs.map(() => null),
    PADH = Array(HO).fill(null);
  if (kind === 'line')
    return new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: '하위 10%',
            data: SIM ? [...PADH, ...SIM.p10] : E.slice(),
            borderWidth: 0,
            pointRadius: 0,
            pointHoverRadius: 0,
            fill: false,
          },
          {
            label: '상위 10%',
            data: SIM ? [...PADH, ...SIM.p90] : E.slice(),
            borderWidth: 0,
            pointRadius: 0,
            pointHoverRadius: 0,
            backgroundColor: 'rgba(224,21,58,.07)',
            fill: '-1',
          },
          {
            label: '중앙값',
            data: SIM ? [...PADH, ...SIM.p50] : E.slice(),
            borderColor: '#e0153a',
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 4,
            pointHoverBorderWidth: 2,
            pointHoverBackgroundColor: '#fff',
          },
          {
            label: '제안가',
            data: offs.map((o) => (o >= 0 ? CONTRACT : null)),
            borderColor: '#262d38',
            borderWidth: 1.5,
            borderDash: [6, 4],
            pointRadius: 0,
            pointHoverRadius: 0,
          },
          {
            label: `상승 후 유지 (+${Math.round(riseG() * 100)}%)`,
            data: [...PADH, ...risePath()],
            borderColor: '#c98a2e',
            borderWidth: 1.5,
            borderDash: [1, 4],
            borderCapStyle: 'round',
            pointRadius: 0,
            pointHoverRadius: 0,
          },
          {
            label: '수집 시세 중앙값',
            data: [...H.map((p) => p.v), ...(HO ? [BASE] : []), ...Array(HO ? M : M + 1).fill(null)],
            borderDash: [],
            cubicInterpolationMode: 'default',
            tension: 0,
            borderColor: '#4f63c9',
            fill: false,
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 4,
            pointHoverBorderWidth: 2,
            pointHoverBackgroundColor: '#fff',
          },
        ],
      },
      plugins: [divider, endLabels],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        layout: { padding: { right: 128, top: 6 } },
        interaction: { mode: 'index', intersect: false },
        elements: { line: { tension: 0, cubicInterpolationMode: 'monotone' } },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            padding: 10,
            bodySpacing: 4,
            titleMarginBottom: 6,
            backgroundColor: 'rgba(38,45,56,.94)',
            cornerRadius: 4,
            caretSize: 5,
            titleFont: { size: 12, weight: '600', family: FONT },
            bodyFont: { size: 12, family: FONT },
            // 한 줄씩 정리해서 보여준다: 시장가(범위) · 제안가 차이 · 최악의 경우
            filter: (it) => it.datasetIndex === (it.dataIndex < HO ? 5 : SIM ? 2 : 3) && it.raw != null,
            callbacks: {
              title: (it) => {
                if (!it.length) return '';
                const i = it[0].dataIndex,
                  o = i - HO;
                return o < 0
                  ? `${labels[i]} 주 · ${HIST.status === 'public' ? '공개 시세 이력' : '수집 시세'}`
                  : `${labels[i]} · ${o === 0 ? '오늘' : `${o}개월 뒤`}`;
              },
              label: (c) => {
                const i = c.dataIndex,
                  o = i - HO;
                if (o < 0)
                  return HIST.status === 'public'
                    ? [
                        `3년 약정 중앙값 ${money(c.raw)}${M === 60 ? ' (5년 환산)' : ''}`,
                        `사업자 ${H[i].n}곳 · GetDeploying 공개 이력`,
                      ]
                    : [`수집 시세 중앙값 ${money(c.raw)}`, `약정 상품 ${H[i].n}개 · ${YR}년 약정가로 환산`];
                const rows = [];
                if (SIM) {
                  const m = SIM.p50[o],
                    d = CONTRACT - m;
                  rows.push(`시장가 중앙값 ${money(m)}  (범위 ${money(SIM.p10[o])}~${money(SIM.p90[o])})`);
                  if (o > 0)
                    rows.push(
                      `제안가 ${money(CONTRACT)} · 시장가보다 ${money(Math.abs(d))} ${d >= 0 ? '높음 → 시장가보다 더 받는 달' : '낮음 → 덜 버는 달'}`,
                    );
                  else rows.push(`제안가 ${money(CONTRACT)}`);
                } else rows.push(`제안가 ${money(CONTRACT)}`);
                if (o > 0) rows.push(`최악의 경우 ${money(risePath()[o])}`);
                return rows;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { color: '#dfe3e9' },
            ticks: {
              autoSkip: false,
              maxRotation: 0,
              color: '#8a94a3',
              font: { size: 11, family: FONT },
              callback: (v) =>
                v === 0 && HO
                  ? [HIST.status === 'public' ? '공개 이력' : '수집 이력', labels[0]]
                  : ticks.has(offs[v])
                    ? [ticks.get(offs[v]), labels[v]]
                    : '',
            },
          },
          y: {
            ...yRange(),
            grid: { color: '#f1f3f6', drawTicks: false },
            border: { display: false },
            ticks: {
              color: '#8a94a3',
              padding: 8,
              font: { size: 11, family: FONT },
              stepSize: 1,
              callback: (v) => '$' + v.toFixed(0),
            },
          },
        },
      },
    });
  const cnt = Array(HB).fill(0);
  if (SIM) for (const gain of ACC.gains) cnt[Math.max(0, Math.min(HB - 1, Math.floor((gain - HLO) / HW)))]++;
  const mids = cnt.map((_, i) => HLO + HW * (i + 0.5));
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels: mids.map((v) => smil(v)),
      datasets: [
        {
          data: cnt.map((n) => (SIM ? (n / SIM.n) * 100 : 0)),
          backgroundColor: mids.map((v) => (v > 0 ? 'rgba(234,0,44,.55)' : 'rgba(102,120,141,.45)')),
          borderWidth: 0,
          barPercentage: 1,
          categoryPercentage: 0.96,
        },
      ],
    },
    plugins: [
      {
        id: 'pz',
        afterDatasetsDraw(ch) {
          const { ctx, chartArea: a, scales } = ch;
          if (!SIM) return;
          const ends = [],
            MK = [
              [SIM.g10, '하위 10%'],
              [SIM.g50, '중앙값'],
              [SIM.g90, '상위 10%'],
            ],
            PX = (v) => scales.x.getPixelForValue((v - HLO) / HW - 0.5);
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = '#262d38';
          MK.forEach(([v]) => {
            const x = PX(v);
            ctx.beginPath();
            ctx.moveTo(x, a.top);
            ctx.lineTo(x, a.bottom);
            ctx.stroke();
          });
          ctx.restore();
          MK.forEach(([v, k]) => {
            const x = PX(v);
            ctx.save();
            ctx.font = '11px sans-serif';
            const t = `${k} ${dw(v)}`,
              w = ctx.measureText(t).width;
            let row = 0;
            while (ends[row] != null && ends[row] > x - 2) row++;
            ends[row] = x + 5 + w;
            const y = a.top + 12 + row * 15;
            ctx.fillStyle = 'rgba(255,255,255,.85)';
            ctx.fillRect(x + 2, y - 11, w + 6, 14);
            ctx.fillStyle = '#262d38';
            ctx.fillText(t, x + 5, y);
            ctx.restore();
          });
        },
      },
    ],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (it) => {
              const i = it[0].dataIndex;
              return `매출 증감 ${dw(HLO + HW * i)} ~ ${dw(HLO + HW * (i + 1))}`;
            },
            label: (c) =>
              `시나리오 비율: ${c.raw.toFixed(1)}% (${Math.round((c.raw / 100) * (SIM ? SIM.n : 0)).toLocaleString()}개)`,
            footer: (it) => {
              const i = it[0].dataIndex;
              return HLO + HW * (i + 1) <= 0
                ? '이 시나리오들은 시장가 판매보다 매출이 적습니다.'
                : '이 시나리오들은 시장가 판매보다 매출이 많습니다.';
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#7b8594', maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
          title: {
            display: true,
            text: `시장가 판매 대비 매출 증감 (${M}개월 누적 · 왼쪽 ▼ 감소 / 오른쪽 ▲ 증가)`,
            color: '#7b8594',
            font: { size: 11 },
          },
        },
        y: {
          min: 0,
          max: SIM ? Math.max(10, Math.ceil(((Math.max(...cnt) / SIM.n) * 100 * 1.25) / 5) * 5) : 20,
          grid: { color: '#edf0f4' },
          border: { display: false },
          ticks: { color: '#7b8594', callback: (v) => `${v}%` },
          title: { display: true, text: '시나리오 비율', color: '#7b8594', font: { size: 11 } },
        },
      },
    },
  });
}
