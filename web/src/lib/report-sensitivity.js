export const HOURS_YEAR = 8760;
export const KRW_PER_EOK = 100_000_000;

function decimal(value) {
  return typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
}

const optionalCost = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const validSessionId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);

export function reportSessionIdFromLink(link, origin) {
  try {
    const url = new URL(link, origin);
    if (url.origin !== origin) return null;
    return url.pathname.match(/^\/agent\/v1\/agent\/sessions\/([A-Za-z0-9_-]{1,100})\/report\.(?:html|xlsx)$/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function missingReportDetails(basis) {
  return Boolean(basis && ![basis.annualOpexUsd, basis.annualDepreciationUsd, basis.targetMarginRate].every(Number.isFinite));
}

/** 계약 기간별 가격({years, price} 목록 또는 {"3": 가격} 객체)을 {"3": 3.18, "5": 2.65}로 맞춘다. 없으면 null. */
export function normalizeTermPrices(terms) {
  const entries = Array.isArray(terms)
    ? terms.map((term) => [term?.years, term?.price])
    : terms && typeof terms === 'object' ? Object.entries(terms) : [];
  const prices = {};
  for (const [years, price] of entries) {
    const y = Number(years), p = decimal(price);
    if (Number.isSafeInteger(y) && y >= 1 && y <= 10 && Number.isFinite(p) && p > 0) prices[y] = p;
  }
  return Object.keys(prices).length ? prices : null;
}

export function sameReportBasis(left, right) {
  if (!left || !right) return false;
  if (left.sessionId && left.sessionId !== right.sessionId) return false;
  return ['model', 'proposalUsd', 'gpuCount', 'utilization', 'annualCostUsd', 'fx'].every((key) => left[key] === right[key]);
}

export function normalizeReportBasis(basis) {
  if (!basis) return null;
  const { model, proposalUsd, gpuCount, utilization, annualCostUsd, fx } = basis;
  if (typeof model !== 'string' || !model.trim() || !Number.isFinite(proposalUsd) || proposalUsd <= 0
      || !Number.isSafeInteger(gpuCount) || gpuCount < 1
      || !Number.isFinite(utilization) || utilization <= 0 || utilization > 100
      || !Number.isFinite(annualCostUsd) || annualCostUsd < 0
      || !Number.isFinite(proposalUsd * gpuCount * HOURS_YEAR)) return null;
  const annualOpexUsd = optionalCost(basis.annualOpexUsd);
  const annualDepreciationUsd = optionalCost(basis.annualDepreciationUsd);
  const hasTarget = Number.isFinite(basis.targetMarginRate) && basis.targetMarginRate < 1;
  const referenceRevenue = proposalUsd * gpuCount * HOURS_YEAR * (utilization / 100);
  const impliedMargin = 1 - annualCostUsd / referenceRevenue;
  const targetMarginRate = hasTarget ? basis.targetMarginRate
    : Number.isFinite(impliedMargin) && impliedMargin < 1 ? impliedMargin : null;
  const capital = basis.investmentAssumptions;
  const investment = {
    initial: optionalCost(capital?.initial), salvage: optionalCost(capital?.salvage),
    years: Number.isInteger(capital?.years) && capital.years > 0 && capital.years <= 100 ? capital.years : null,
  };
  return {
    ...(Object.values(investment).some(value => value !== null) ? { investmentAssumptions: investment } : {}),
    ...(basis.costConfirmed === true ? { costConfirmed: true } : {}),
    model: model.trim(), proposalUsd, gpuCount, utilization, annualCostUsd, targetMarginRate,
    targetMarginInferred: targetMarginRate !== null && (!hasTarget || basis.targetMarginInferred === true),
    sessionId: validSessionId(basis.sessionId) ? basis.sessionId : null,
    annualOpexUsd: annualOpexUsd ?? (annualDepreciationUsd === null ? null : optionalCost(annualCostUsd - annualDepreciationUsd)),
    annualDepreciationUsd: annualDepreciationUsd ?? (annualOpexUsd === null ? null : optionalCost(annualCostUsd - annualOpexUsd)),
    fx: Number.isFinite(fx) && fx > 0 && Number.isFinite(fx * annualCostUsd)
      && Number.isFinite(fx * proposalUsd * gpuCount * HOURS_YEAR) ? fx : null,
    incomplete: basis.incomplete === true,
    termPrices: normalizeTermPrices(basis.termPrices)
  };
}

export function reportBasis(session) {
  if (session?.step !== 'DONE' || !session.report_ready) return null;
  const { simulation, assumptions } = session;
  const applied = simulation?.appliedAssumptions;
  const rate = decimal(applied?.utilization ?? assumptions?.utilization);
  const target = decimal(assumptions?.target_rate ?? session.request?.pricing?.targetRate);
  const method = simulation?.pricingMethod ?? assumptions?.pricing_method ?? session.request?.pricing?.method;
  const targetMarginRate = method === 'COST_MARKUP' && Number.isFinite(target) && target > -1 ? target / (1 + target)
    : method === 'REVENUE_MARGIN' ? target : NaN;
  const approvedDepreciation = session.approval?.breakdown_ok && Array.isArray(session.approval.breakdown)
    ? session.approval.breakdown.find((item) => item.group === '감가상각')?.annual_usd : null;
  return normalizeReportBasis({
    sessionId: session.id,
    model: assumptions?.model_name || session.market?.model_name || assumptions?.model_id || session.goal?.model_id,
    investmentAssumptions: {
      initial: decimal(applied?.acquisitionCostUsd), salvage: decimal(applied?.residualValueUsd),
      years: decimal(applied?.depreciationYears),
    },
    costConfirmed: simulation?.costCompleteness === 'COMPLETE',
    proposalUsd: decimal(simulation?.candidatePrice),
    gpuCount: decimal(applied?.gpuCount ?? assumptions?.gpu_count),
    utilization: Number((rate * 100).toFixed(8)),
    annualCostUsd: decimal(simulation?.annualCost),
    annualOpexUsd: decimal(applied?.annualOperatingCostUsd),
    annualDepreciationUsd: decimal(applied?.annualStraightLineDepreciationUsd ?? applied?.annualCapitalRecoveryUsd ?? approvedDepreciation),
    targetMarginRate,
    fx: decimal(applied?.inputFxKrwPerUsd ?? assumptions?.fx_krw_per_usd),
    incomplete: simulation?.costCompleteness === 'INCOMPLETE',
    termPrices: normalizeTermPrices(session.terms)
  });
}

export function forecastReport({ gpuCount, annualCostUsd, annualOpexUsd, targetMarginRate, targetMarginInferred }, priceUsd, utilization) {
  const capacity = gpuCount * HOURS_YEAR;
  const billedHours = capacity * utilization / 100;
  const revenue = priceUsd * billedHours;
  const difference = revenue - annualCostUsd;
  // The report serializes annual cost to 6 decimal places and its proposal to 12.
  const tolerance = 0.5e-6 + billedHours * 0.5e-12 + Math.max(revenue, annualCostUsd) * Number.EPSILON * 4;
  const profit = Math.abs(difference) <= tolerance ? 0 : difference;
  const breakEvenPrice = billedHours > 0 ? annualCostUsd / billedHours : null;
  const targetPrice = breakEvenPrice !== null && Number.isFinite(targetMarginRate) ? breakEvenPrice / (1 - targetMarginRate) : null;
  const meetsTarget = !targetMarginInferred && Number.isFinite(targetMarginRate) && revenue > 0
    && profit >= 0 && revenue * (1 - targetMarginRate) - annualCostUsd >= -tolerance;
  return {
    billedHours, revenue, profit, meetsTarget,
    ebitda: Number.isFinite(annualOpexUsd) ? revenue - annualOpexUsd : null,
    margin: revenue > 0 ? profit / revenue * 100 : null,
    breakEvenPrice, targetPrice,
    breakEven: annualCostUsd / (capacity * priceUsd) * 100
  };
}

export function reportHeatmapPrices(basis, priceUsd) {
  const breakEvenPrice = basis.annualCostUsd / (basis.gpuCount * HOURS_YEAR);
  const low = Math.min(basis.proposalUsd, priceUsd, breakEvenPrice || basis.proposalUsd) * 0.75;
  const high = Math.min(Number.MAX_VALUE / (basis.gpuCount * HOURS_YEAR * (basis.fx ?? 1)),
    Math.max(basis.proposalUsd * 1.25, priceUsd * 1.1, breakEvenPrice * 2));
  const rawStep = (high - low) / 7;
  const order = 10 ** Math.floor(Math.log10(rawStep));
  const roundedStep = [1, 2, 2.5, 5, 10].map((factor) => factor * order).find((step) => step >= rawStep);
  const prices = [basis.proposalUsd, priceUsd];
  if (roundedStep > 0 && Number.isFinite(roundedStep)) {
    const first = Math.max(1, Math.floor(low / roundedStep));
    const last = Math.min(Math.ceil(high / roundedStep), first + 9);
    for (let i = first; i <= last; i++) {
      const price = Number((i * roundedStep).toPrecision(12));
      if (Number.isFinite(price * basis.gpuCount * HOURS_YEAR * (basis.fx ?? 1))) prices.push(price);
    }
  }
  return [...new Set(prices)].sort((a, b) => a - b);
}
