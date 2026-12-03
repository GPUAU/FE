import { computed, ref, shallowRef, watch, onBeforeUnmount, reactive, onMounted } from 'vue';
import { MODELS, PRESETS, F60, TERM, SEED, EX_PER_GPU } from './forecast-data.js';
import { termsBase, termPrices, money, analyze, simulate } from './forecast-engine.js';
import { loadHistory } from './forecast-history.js';
import { takeContractHandoff } from '../../stores/contract-handoff.js';
import { fxState, loadFx } from '../../stores/fx.js';
import { appliedRate } from '../../lib/fx.js';

const startPrice = (model, months) => Number(termsBase(MODELS[model].tiers[0], months).toFixed(2));
const form = ref({
  model: 'B300',
  months: 36,
  price: startPrice('B300', 36),
  count: 5000,
  gpus: 64,
  util: 75,
  timing: [2, 6, 18],
  size: [35, 42, 49],
  riseChance: 50,
  riseLikely: 12,
  riseMax: 25,
  noDrop: 15,
  inv: Math.round(EX_PER_GPU.inv * 64),
  opex: Math.round(EX_PER_GPU.opex * 64),
  salvage: 0,
  target: 12,
  exampleCost: true,
});
const tier = ref('gpuaas'),
  results = shallowRef({}),
  periods = shallowRef({});
const backend = reactive({ supportsModel: true });
const nullable = (v) => (v === '' || v == null ? null : Number(v));
function validate(f) {
  const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
  const ordered = (a, max) => a.every((v, i) => inRange(v, 0, max) && (!i || a[i - 1] <= v));
  if (!inRange(f.price, 0, 1000) || f.price === 0 || f.price === 1000)
    return '제안가는 0보다 크고 1,000 미만인 금액으로 입력하세요.';
  if (!Number.isInteger(f.gpus) || f.gpus < 1) return '수량은 1 이상의 정수로 입력하세요.';
  if (!inRange(f.util, 0, 100) || !f.util) return '가동률은 0보다 크고 100% 이하여야 합니다.';
  if (!ordered(f.timing, 120))
    return '인하 시점은 빠르면 ≤ 가장 유력 ≤ 늦으면 순서로, 0~120개월 사이로 입력하세요.';
  if (!ordered(f.size, 95)) return '인하 폭은 작으면 ≤ 가장 유력 ≤ 크면 순서로, 0~95% 사이로 입력하세요.';
  if (!inRange(f.riseChance, 0, 100) || !ordered([f.riseLikely, f.riseMax], 200))
    return '선상승은 확률 0~100%, 상승 폭 ≤ 최대 상승(200% 이하)으로 입력하세요.';
  if (!inRange(f.noDrop, 0, 100)) return '인하 없음 확률은 0~100% 사이로 입력하세요.';
  const irr = [f.inv, f.opex, f.target].map(nullable);
  if (
    irr.some((v) => v !== null) &&
    (irr.some((v) => !Number.isFinite(v)) ||
      f.inv <= 0 ||
      f.opex < 0 ||
      f.target <= -100 ||
      f.target >= 1000 ||
      nullable(f.salvage) < 0)
  )
    return 'IRR을 계산하려면 초기 투자금·연간 운영비·목표 IRR을 올바르게 입력하세요.';
  return '';
}
export function useForecast() {
  const history = shallowRef({ pts: [], status: 'loading' }),
    progress = ref(0),
    running = ref(false);
  const message = ref(''),
    error = ref(false),
    live = shallowRef(null),
    tour = ref(false),
    from = ref('');
  let controller, tourTimer;
  const modelData = computed(() => MODELS[form.value.model]);
  const tiers = computed(() => [
    ...modelData.value.tiers,
    { id: 'all', name: '전체 GPUaaS', desc: '4개 유형 합산', pts: modelData.value.tiers.flatMap((t) => t.pts) },
  ]);
  const acc = computed(() => (running.value && live.value ? live.value : results.value[tier.value]));
  const ctx = computed(() => {
    const f = form.value,
      M = f.months,
      MD = modelData.value,
      TIERS = tiers.value;
    const selected = TIERS.find((t) => t.id === tier.value) || TIERS[0];
    const PRESET = Object.keys(PRESETS).find(
      (k) => PRESETS[k].t.join() === f.timing.join() && Math.round(PRESETS[k].none * 100) === f.noDrop,
    );
    const FX = fxState.fx;
    const fxRate = () => appliedRate(FX, null).rate;
    const fxNote = () =>
      fxRate() == null
        ? ''
        : `원화 환산 ${fxRate().toLocaleString('ko-KR')}원/USD · ${FX.rate.source_name || '한국수출입은행'} ${FX.rate.reference_date} 고시${FX.stale ? ' · 최신 환율이 아닐 수 있습니다' : ''}`;
    const metadata = acc.value?.metadata;
    return {
      MODEL: f.model,
      M,
      YR: M / 12,
      MD,
      TIERS,
      TIER: selected.id,
      selected,
      BASE: termsBase(selected, M),
      GPUS: f.gpus,
      UTIL: f.util / 100,
      HOURS: ((730 * f.util) / 100) * f.gpus,
      CONTRACT: Number(f.price),
      N: f.count,
      TIME_TRI: [...f.timing],
      SIZE_TRI: f.size.map((x) => x / 100),
      P_UP: f.riseChance / 100,
      UP_TRI: [Math.min(0.05, f.riseLikely / 100), f.riseLikely / 100, f.riseMax / 100],
      P_NONE: f.noDrop / 100,
      IRR_IN: {
        inv: nullable(f.inv),
        opex: nullable(f.opex),
        salv: nullable(f.salvage) ?? 0,
        tgt: nullable(f.target) == null ? null : f.target / 100,
      },
      IRR_EX: f.exampleCost,
      PRESET,
      SEED,
      F60,
      TERM,
      VOL: 0.5,
      PEER_FORM: MD.form,
      META: metadata,
      backend,
      MODEL_PARAM: backend.supportsModel,
      termPts: (pts) => termPrices(pts, M),
      volModel: () => metadata?.modelCode || (backend.supportsModel ? f.model : 'B300'),
      FX,
      fxRate,
      fxNote,
    };
  });
  const analysis = computed(() => analyze(ctx.value, acc.value));
  watch(
    () => [form.value.model, form.value.months],
    async ([model, m], _, clean) => {
      const abort = new AbortController();
      clean(() => abort.abort());
      history.value = { pts: [], status: 'loading' };
      try {
        const h = await loadHistory(model, m, abort.signal);
        if (!abort.signal.aborted) history.value = h;
      } catch (e) {
        if (!abort.signal.aborted) message.value = e.message;
      }
    },
    { immediate: true },
  );
  watch(
    () => form.value.gpus,
    (g) => {
      if (form.value.exampleCost && Number.isInteger(g) && g > 0) {
        form.value.inv = Math.round(EX_PER_GPU.inv * g);
        form.value.opex = Math.round(EX_PER_GPU.opex * g);
      }
    },
    { flush: 'sync' },
  );
  watch(
    form,
    () => {
      if (Object.keys(results.value).length)
        message.value = '조건이 변경되었습니다. 다시 실행해 결과를 확인하세요.';
      results.value = {};
      periods.value = {};
      live.value = null;
      progress.value = 0;
      error.value = false;
    },
    { deep: true, flush: 'sync' },
  );
  function select(model, months) {
    if (running.value || (model === form.value.model && months === form.value.months)) return;
    Object.assign(form.value, { model, months, price: startPrice(model, months) });
    tier.value = 'gpuaas';
  }
  function applyHandoff(h) {
    if (!h || ![3, 5].includes(Number(h.years)) || !(h.priceUsd > 0 && h.priceUsd < 1000)) return;
    const id = String(h.model || '')
      .trim()
      .toUpperCase();
    select(Object.hasOwn(MODELS, id) ? id : form.value.model, h.years * 12);
    form.value.price = Number(h.priceUsd);
    if (Number.isInteger(Number(h.gpuCount)) && h.gpuCount > 0) form.value.gpus = Number(h.gpuCount);
    if (h.utilization > 0 && h.utilization <= 100) form.value.util = Number(h.utilization);
    from.value =
      (h.priceSource === 'review' ? '검토 판매가' : h.years + '년 계약가') + ' ' + money(form.value.price);
    message.value =
      `제안가 × 수익성 분석에서 ${from.value}, ${h.years}년 계약, GPU ${form.value.gpus}장 · 가동률 ${form.value.util}%를 가져왔습니다.` +
      (Object.hasOwn(MODELS, id)
        ? ''
        : ` ${id} 모델은 시뮬레이션 대상이 아니라 ${form.value.model} 시세로 비교합니다.`);
  }
  onMounted(() => {
    applyHandoff(takeContractHandoff());
    loadFx();
    let seen = false;
    try {
      seen = localStorage.getItem('gpuau.contractTour.v1') === 'done';
    } catch {}
    if (!seen || from.value)
      tourTimer = setTimeout(() => {
        if (!running.value) tour.value = true;
      }, 400);
  });
  function closeTour() {
    tour.value = false;
    from.value = '';
    try {
      localStorage.setItem('gpuau.contractTour.v1', 'done');
    } catch {}
  }
  async function run() {
    if (running.value) return;
    const invalid = validate(form.value);
    if (invalid) {
      error.value = true;
      message.value = invalid;
      return;
    }
    clearTimeout(tourTimer);
    controller = new AbortController();
    const { signal } = controller;
    const c = ctx.value;
    error.value = false;
    live.value = null;
    results.value = {};
    periods.value = {};
    running.value = true;
    progress.value = 0;
    message.value = '시나리오 계산 중…';
    try {
      const primary = await simulate(c, signal, (batch) => {
        live.value = batch;
        progress.value = batch.sim.n;
      });
      results.value = { [tier.value]: primary };
      message.value = '기간별·사업자 유형별 비교표를 계산하고 있습니다…';
      for (const t of c.TIERS.filter((t) => t.id !== tier.value)) {
        const group = await simulate({ ...c, BASE: termsBase(t, c.M) }, signal);
        results.value = { ...results.value, [t.id]: group };
      }
      for (const m of [36, 60]) {
        const price = termsBase(c.TIERS[0], m);
        const group =
          m === c.M && price === c.CONTRACT
            ? results.value.gpuaas
            : await simulate({ ...c, BASE: price, CONTRACT: price, M: m, YR: m / 12 }, signal);
        periods.value = { ...periods.value, [m]: { ...group.sim, c: price } };
      }
      message.value = `완료 · 시나리오 ${c.N.toLocaleString()}개 · 시드 ${SEED}`;
    } catch (e) {
      if (!signal.aborted) {
        error.value = true;
        message.value = e.message;
      }
    } finally {
      running.value = false;
      live.value = null;
      if (!results.value[tier.value]) progress.value = 0;
    }
  }
  onBeforeUnmount(() => {
    controller?.abort();
    clearTimeout(tourTimer);
  });
  return {
    form,
    tier,
    tiers,
    ctx,
    acc,
    analysis,
    results,
    periods,
    progress,
    running,
    message,
    error,
    history,
    select,
    run,
    tour,
    closeTour,
    from,
  };
}
