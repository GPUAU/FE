// Chart.js (기존 /static/vendor/chart.umd.min.js 4.4.1 과 같은 판).
// 기존 app.js chartBase() 처럼 그래프를 만들 때마다 글꼴·색 기본값을 사이트 CSS 변수에 맞춘다.
import BaseChart from 'chart.js/auto';

function applyDefaults() {
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  BaseChart.defaults.font.family = css('--f-sans');
  BaseChart.defaults.font.size = 12;
  BaseChart.defaults.color = css('--ink-2');
  BaseChart.defaults.borderColor = css('--line-2');
}

export class Chart extends BaseChart {
  constructor(item, config) {
    applyDefaults();
    super(item, config);
  }
}

// 웹 글꼴을 다 받은 뒤 이미 그린 그래프의 글자 폭을 다시 잰다 (기존 sk-typography.js).
if (typeof document !== 'undefined' && document.fonts) {
  Promise.all([document.fonts.load('400 14px "Pretendard Variable"'), document.fonts.load('500 16px "Pretendard Variable"')])
    .then(() => Object.values(BaseChart.instances || {}).forEach(chart => { if (chart.canvas?.isConnected) chart.update('none'); }))
    .catch(() => {});
}
