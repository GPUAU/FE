import {
  forecastReport,
  HOURS_YEAR,
  KRW_PER_EOK,
  missingReportDetails,
  normalizeReportBasis,
  reportHeatmapPrices,
} from "./report-sensitivity.mjs?v=report-margin-target";

const number = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const price = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const quoteUnits = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const reviewPriceFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});
const sensitivityRates = [30, 40, 50, 60, 70, 80, 90, 100];
const heatmapRates = Array.from({ length: 15 }, (_, index) => 100 - index * 5);
const reviewMarginKey = "gpuau.review-margin-pct.v1";
const rateLabel = (rate) => `${number.format(rate)}%`;
const usd = (value) =>
  `$${value < 0.0001 && value > 0 ? value.toPrecision(3) : price.format(value)}`;
const profitTone = ({ profit, meetsTarget }) =>
  profit < 0
    ? "profit-loss"
    : meetsTarget
      ? "profit-target"
      : "profit-nonnegative";
const profitLabel = ({ profit, meetsTarget }, hasTarget) => {
  if (profit < 0) return "영업손실";
  if (meetsTarget) return "목표 달성";
  if (profit === 0) return "손익분기";
  return hasTarget ? "목표 미달" : "영업흑자";
};
const minimumQuote = (value) => {
  if (!Number.isFinite(value)) return "—";
  const cents = value * 100;
  return (
    "$" + quoteUnits.format(Math.ceil(cents - Number.EPSILON * cents) / 100)
  );
};

export function mountReportSensitivity(host, imported, restoreDetails) {
  const root = host.attachShadow({ mode: "open" });
  host.replaceChildren();
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = new URL(
    "./report-sensitivity.css?v=report-palette-teal",
    import.meta.url,
  ).href;
  let basis = normalizeReportBasis(imported);
  const template = document.createElement("template");
  template.innerHTML = `<div class="shell report-sensitivity">
    ${
      basis
        ? `<section class="panel controls" aria-labelledby="report-conditions-title">
      <h2 id="report-conditions-title">검토 조건</h2>
      <div class="core-fields report-fields">
        <div><span class="report-field-label">GPU 모델</span><p id="reportModel"></p></div>
        <div><label for="reportPrice">검토 판매가</label>
          <div class="number-field"><input id="reportPrice" type="number" min="0" step="any" required
            aria-describedby="reportPriceSource reportPriceError"><span>USD/GPU·시간</span></div>
        </div>
        <div><label for="reviewMargin">검토 목표 영업이익률</label>
          <div class="number-field"><input id="reviewMargin" type="number" min="0" step="any" value="30"
            aria-describedby="reviewMarginHint reviewMarginError"><span>%</span></div>
          <p class="hint" id="reviewMarginHint">색상 판정과 목표 임대가에 적용합니다.</p>
          <p class="error" id="reviewMarginError" role="alert" hidden>0% 이상 100% 미만으로 입력하세요.</p>
        </div>
      </div>
      <div class="report-source"><p class="hint" id="reportPriceSource"></p>
        <button class="reset" id="resetReportPrice" type="button" hidden>보고서 제안가 적용</button></div>
      <p class="error" id="reportPriceError" role="alert" hidden>0보다 큰 검토 임대단가를 입력하세요.</p>
    </section>
    <div id="dashboard">
      <section class="panel section" aria-labelledby="sensitivity-title">
        <div class="section-head"><div><h2 id="sensitivity-title">가동률별 매출·영업이익</h2>
          <p>검토 임대단가를 유지한 채 과금 가동률을 바꿔 봅니다.</p></div><span id="bepChip" class="bep-chip"></span></div>
        <div class="table-scroll" tabindex="0" role="region" aria-label="과금 가동률별 연간 손익">
          <table class="sensitivity-table"><caption class="sr-only">검토 임대단가의 가동률별 연간 손익</caption>
            <thead id="sensitivityHead"></thead><tbody id="sensitivityBody"></tbody>
          </table>
        </div>
        <details class="method" id="restoreReport" hidden>
          <summary>완료 보고서에서 상세값 채우기</summary>
          <form id="restoreReportForm">
            <label for="restoreReportLink">보고서 PDF 또는 엑셀 링크</label>
            <div class="number-field"><input id="restoreReportLink" type="text" required></div>
            <p class="hint">청구서 분석 완료 화면의 보고서 다운로드 링크를 복사해 붙여 넣으세요.</p>
            <button type="submit" class="reset">상세값 가져오기</button>
            <p id="restoreReportStatus" class="hint" role="status"></p>
          </form>
        </details>
        <details class="method"><summary>가동률별 매출·영업이익 계산식</summary>
          <dl class="equations">
            <div class="equation"><dt>연간 과금 GPU 시간</dt><dd id="billedHoursFormula"></dd></div>
            <div class="equation"><dt>연 매출</dt><dd>검토 임대단가 × 연간 과금 GPU 시간</dd></div>
            <div class="equation"><dt>연 EBITDA</dt><dd>연 매출 − 보고서 연간 운영비</dd></div>
            <div class="equation"><dt>연 영업이익</dt><dd id="profitFormula"></dd></div>
            <div class="equation"><dt>영업이익률</dt><dd>연 영업이익 ÷ 연 매출 × 100</dd></div>
            <div class="equation"><dt>손익분기 임대가</dt><dd>보고서 연 총원가 ÷ 연간 과금 GPU 시간</dd></div>
            <div class="equation"><dt>목표 임대가</dt><dd id="targetQuoteFormula"></dd></div>
          </dl>
          <p class="hint" id="reportCostNote"></p>
        </details>
      </section>
      <section class="panel section" aria-labelledby="heatmap-title">
        <div class="section-head"><div><h2 id="heatmap-title">임대단가 × 가동률 히트맵</h2>
          <p>각 칸은 연 영업이익입니다. 열 제목을 선택하면 해당 단가가 가동률별 매출·영업이익 표에 적용됩니다.</p></div></div>
        <ul class="profit-legend" aria-label="영업이익 색상 기준">
          <li class="profit-fill profit-loss">영업손실</li>
          <li id="nonnegativeLegend" class="profit-fill profit-nonnegative">손익분기 이상</li>
          <li id="targetLegend" class="profit-fill profit-target" hidden></li>
          <li class="profit-legend-line">첫 흑자 칸</li>
          <li class="profit-legend-note">색이 진할수록 손익 금액이 큽니다</li>
        </ul>
        <div class="table-scroll" tabindex="0" role="region" aria-label="임대단가와 가동률별 연간 영업이익">
          <table class="heatmap-table"><caption id="heatmapCaption" class="sr-only"></caption>
            <thead id="heatmapHead"></thead><tbody id="heatmapBody"></tbody>
          </table>
        </div>
        <details class="method"><summary>히트맵 계산식</summary>
          <dl class="equations">
            <div class="equation"><dt>각 칸의 연 영업이익</dt><dd>열의 단가 × GPU 수 × 8,760시간 × 행의 과금 가동률 − 보고서 연 총원가</dd></div>
            <div class="equation"><dt>손익분기 가동률</dt><dd>보고서 연 총원가 ÷ (검토 임대단가 × GPU 수 × 8,760시간) × 100</dd></div>
          </dl>
          <p class="hint" id="heatmapUnit"></p>
        </details>
      </section>
    </div>`
        : `<section class="panel controls" aria-labelledby="report-empty-title">
      <h2 id="report-empty-title">적용할 청구서 보고서가 없습니다</h2>
      <p class="hint">청구서 분석을 완료한 뒤 결과 화면에서 ‘제안가 × 수익성 분석 보기’를 선택하세요.</p>
      <p class="report-empty-action"><a href="#cost">청구서 분석으로 이동</a></p>
    </section>`
    }
  </div>`;
  root.append(stylesheet, template.content);
  if (!basis) return;

  const get = (id) => root.getElementById(id);
  const put = (id, value) => {
    get(id).textContent = value;
  };
  const input = get("reportPrice");
  const marginInput = get("reviewMargin");
  try {
    marginInput.value =
      sessionStorage.getItem(reviewMarginKey) ?? marginInput.value;
  } catch {
    /* Storage is optional. */
  }
  const rates = [...new Set([...sensitivityRates, basis.utilization])].sort(
    (a, b) => a - b,
  );
  const heatmapRows = [...new Set([...heatmapRates, basis.utilization])].sort(
    (a, b) => b - a,
  );
  const unit = basis.fx ? "억 원" : "USD";
  let priceUsd = basis.proposalUsd;
  const amount = (value) => {
    if (value === null) return "—";
    const displayed = basis.fx ? (value * basis.fx) / KRW_PER_EOK : value;
    return Math.abs(displayed) > 0 && Math.abs(displayed) < 0.005
      ? `${displayed < 0 ? "−" : "+"}<0.01`
      : number.format(displayed);
  };
  const reportPin = '<small class="quote-pin">보고서 기준</small>';

  function displayReviewPrice() {
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return;
    input.value = reviewPriceFormat.format(priceUsd);
    input.title =
      input.valueAsNumber === priceUsd
        ? ""
        : `계산 단가 ${priceUsd} USD/GPU·시간`;
  }

  displayReviewPrice();
  get("sensitivityHead")
    .closest("table")
    .style.setProperty("--rate-columns", rates.length);
  put("reportModel", basis.model);
  put(
    "billedHoursFormula",
    `${number.format(basis.gpuCount)}대 × ${number.format(HOURS_YEAR)}시간 × 과금 가동률`,
  );
  put(
    "profitFormula",
    `연 매출 − 보고서 연 총원가 (${amount(basis.annualCostUsd)} ${unit})`,
  );
  put(
    "heatmapCaption",
    `행은 가동률, 열은 임대단가이며 각 칸은 연 영업이익(${unit})입니다.`,
  );
  put(
    "heatmapUnit",
    basis.fx
      ? `보고서 환율(1달러 = ${number.format(basis.fx)}원)을 적용해 억 원 단위로 표시합니다.`
      : "보고서 통화인 USD로 표시합니다.",
  );

  function render() {
    const reportMargin =
      Number.isFinite(basis.targetMarginRate) && !basis.targetMarginInferred
        ? rateLabel(basis.targetMarginRate * 100)
        : "";
    const marginPct = marginInput.valueAsNumber;
    const hasTarget = marginPct >= 0 && marginPct < 100;
    const invalidTarget =
      marginInput.validity.badInput || (marginInput.value !== "" && !hasTarget);
    const target = hasTarget ? `${marginPct}%` : "";
    const scenario = {
      ...basis,
      targetMarginRate: hasTarget ? marginPct / 100 : null,
      targetMarginInferred: false,
    };
    get("reviewMarginError").hidden = !invalidTarget;
    if (invalidTarget) marginInput.setAttribute("aria-invalid", "true");
    else marginInput.removeAttribute("aria-invalid");
    put(
      "reportPriceSource",
      `보고서 제안가 ${usd(basis.proposalUsd)} · GPU ${number.format(basis.gpuCount)}대 · 기준 과금 가동률 ${rateLabel(basis.utilization)}` +
        (reportMargin ? ` · 보고서 가격 산정 영업이익률 ${reportMargin}` : ""),
    );
    get("targetLegend").hidden = !target;
    put("targetLegend", target ? `목표 이익률 ${target} 달성` : "");
    put(
      "nonnegativeLegend",
      target ? "손익분기 이상 · 목표 미달" : "손익분기 이상",
    );
    get("restoreReport").hidden =
      !missingReportDetails(basis) || !restoreDetails;
    put(
      "targetQuoteFormula",
      `손익분기 임대가 ÷ (1 − ${target || "검토 목표 영업이익률"})`,
    );
    put(
      "reportCostNote",
      "보고서에 산정된 운영비·감가상각비·연 총원가를 모든 가동률에 동일하게 적용합니다. 최소 임대가는 센트 단위로 올림합니다.",
    );
    const valid =
      priceUsd > 0 &&
      Number.isFinite(priceUsd * basis.gpuCount * HOURS_YEAR * (basis.fx ?? 1));
    get("reportPriceError").hidden = valid;
    get("resetReportPrice").hidden = priceUsd === basis.proposalUsd;
    get("dashboard").hidden = !valid;
    if (!valid) {
      input.setAttribute("aria-invalid", "true");
      return;
    }
    input.removeAttribute("aria-invalid");

    const series = rates.map((rate) =>
      forecastReport(scenario, priceUsd, rate),
    );
    const bep = series[0].breakEven;
    const firstNonnegative = series.findIndex(({ profit }) => profit >= 0);
    const bepColumn = (index) =>
      index === firstNonnegative ? " bep-column" : "";
    put(
      "bepChip",
      bep <= 100
        ? `손익분기 가동률 ${rateLabel(bep)}`
        : "가동률 100%에서도 손익분기 미달",
    );
    get("bepChip").classList.toggle("bep-unreachable", bep > 100);
    get("sensitivityHead").innerHTML =
      '<tr><th scope="col">과금 가동률</th>' +
      rates
        .map((rate, index) => {
          const bepPin =
            index === firstNonnegative
              ? `<small class="quote-pin bep-pin">${series[index].profit === 0 ? "손익분기" : "첫 흑자 구간"}</small>`
              : "";
          return `<th scope="col" class="${bepColumn(index)}">${rateLabel(rate)}${bepPin}${rate === basis.utilization ? reportPin : ""}</th>`;
        })
        .join("") +
      "</tr>";
    const rows = [
      [`연 매출 (${unit})`, ({ revenue }) => amount(revenue)],
      [`연 EBITDA (${unit})`, ({ ebitda }) => amount(ebitda)],
      [`연간 감가상각비 (${unit})`, () => amount(basis.annualDepreciationUsd)],
      [`연 영업이익 (${unit})`, ({ profit }) => amount(profit), "profit-row"],
      [
        "영업이익률",
        ({ margin }) => (margin === null ? "—" : rateLabel(margin)),
        "margin-row",
      ],
      [
        "손익분기 임대가",
        ({ breakEvenPrice }) => minimumQuote(breakEvenPrice),
      ],
      [
        "목표 임대가",
        ({ targetPrice }) => minimumQuote(targetPrice),
      ],
    ];
    get("sensitivityBody").innerHTML =
      rows
        .map(([label, display, rowClass = ""]) => {
          const cells = series.map((point, index) => {
            const tone = rowClass ? profitTone(point) : "";
            return `<td class="${tone}${bepColumn(index)}">${display(point)}</td>`;
          });
          return `<tr class="${rowClass}"><th scope="row">${label}</th>${cells.join("")}</tr>`;
        })
        .join("") +
      '<tr class="profit-status"><th scope="row">가동률별 손익</th>' +
      series
        .map(
          (point, index) =>
            `<td class="profit-fill ${profitTone(point)}${bepColumn(index)}">${profitLabel(point, hasTarget)}</td>`,
        )
        .join("") +
      "</tr>";

    const grid = reportHeatmapPrices(basis, priceUsd);
    const current = (value) => (value === priceUsd ? " heat-current" : "");
    get("heatmapHead").innerHTML =
      `<tr><th scope="col">가동률 · ${unit}</th>${grid
        .map(
          (value) =>
            `<th scope="col" class="${current(value)}"><button type="button" data-price="${value}" aria-pressed="${value === priceUsd}">
        ${usd(value)}${value === basis.proposalUsd ? '<small class="quote-pin">보고서 제안가</small>' : ""}</button></th>`,
        )
        .join("")}</tr>`;
    const heatPoints = heatmapRows.map((rate) =>
      grid.map((value) => forecastReport(scenario, value, rate)),
    );
    const profits = heatPoints.flat().map(({ profit }) => profit);
    const maxLoss = Math.max(0, ...profits.map((profit) => -profit));
    const maxGain = Math.max(0, ...profits);
    // 칸의 진하기: 손실은 최대 손실 대비, 흑자는 최대 이익 대비 크기(0~1).
    const heat = (profit) => {
      const scale = profit < 0 ? maxLoss : maxGain;
      return scale > 0 ? Math.min(1, Math.abs(profit) / scale).toFixed(3) : "0";
    };
    get("heatmapBody").innerHTML = heatmapRows
      .map(
        (rate, rowIndex) =>
          `<tr><th scope="row">${rateLabel(rate)}${rate === basis.utilization ? reportPin : ""}</th>${grid
            .map((value, columnIndex) => {
              const point = heatPoints[rowIndex][columnIndex];
              const { profit, margin } = point;
              // 행에서 손실→흑자로 바뀌는 첫 칸에 손익분기 경계선을 그린다.
              const firstProfit =
                profit >= 0 &&
                columnIndex > 0 &&
                heatPoints[rowIndex][columnIndex - 1].profit < 0
                  ? " heat-first-profit"
                  : "";
              const formatted = amount(profit);
              const sign = profit > 0 && !formatted.startsWith("+") ? "+" : "";
              const status = profitLabel(point, hasTarget);
              const detail =
                margin === null
                  ? status
                  : `영업이익률 ${rateLabel(margin)} · ${status}`;
              return `<td class="profit-fill ${profitTone(point)}${current(value)}${firstProfit}" style="--heat:${heat(profit)}" title="${detail}">${sign}${formatted}</td>`;
            })
            .join("")}</tr>`,
      )
      .join("");
  }

  get("restoreReportForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    put("restoreReportStatus", "완료 보고서에서 상세값을 가져오고 있습니다.");
    try {
      basis = await restoreDetails(get("restoreReportLink").value.trim());
      render();
      input.focus({ preventScroll: true });
    } catch (error) {
      put("restoreReportStatus", error.message);
    } finally {
      button.disabled = false;
    }
  });
  input.addEventListener("input", () => {
    priceUsd = input.valueAsNumber;
    input.title = "";
    render();
  });
  input.addEventListener("blur", displayReviewPrice);
  marginInput.addEventListener("input", () => {
    render();
    if (!marginInput.hasAttribute("aria-invalid")) {
      try {
        sessionStorage.setItem(reviewMarginKey, marginInput.value);
      } catch {
        /* Storage is optional. */
      }
    }
  });
  get("resetReportPrice").addEventListener("click", () => {
    priceUsd = basis.proposalUsd;
    displayReviewPrice();
    render();
    input.focus();
  });
  get("heatmapHead").addEventListener("click", (event) => {
    const choice = event.target.closest("[data-price]");
    if (!choice) return;
    priceUsd = Number(choice.dataset.price);
    displayReviewPrice();
    render();
    get("heatmapHead")
      .querySelector('[data-price="' + choice.dataset.price + '"]')
      ?.focus({ preventScroll: true });
  });
  render();
}
