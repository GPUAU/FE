<script setup>
import { ref } from 'vue';
import { investmentStore } from '../../stores/investment.js';
import { PRESETS, MODEL_IDS, EX_PER_GPU, LEASE } from './forecast-data.js';
defineProps(['ctx', 'analysis', 'running', 'error', 'progress', 'message', 'complete']);
const form = defineModel({ required: true });
defineEmits(['model', 'term', 'run', 'tour']);
function applyPreset(p) {
  form.value.timing = [...p.t];
  form.value.noDrop = Math.round(100 * p.none);
}
function importIrrAssumptions() {
  const fields = investmentStore.irr.fields;
  Object.assign(form.value, {
    exampleCost: false,
    inv: fields.initial,
    opex: fields.opex,
    salvage: fields.salvage === '' ? 0 : fields.salvage,
    target: fields.target === '' ? form.value.target : fields.target,
  });
}

const costPanel = ref(null),
  investment = ref(null);
function openCost() {
  if (!costPanel.value) return;
  costPanel.value.open = true;
  costPanel.value.scrollIntoView({ block: 'center', behavior: 'smooth' });
  investment.value?.focus({ preventScroll: true });
}
defineExpose({ openCost });
const presetTitle = (p) =>
  `가장 유력 ${p.t[1]}개월 · 범위 ${p.t[0]}~${p.t[2]}개월 · 계약 기간 안에 인하 없음 ${Math.round(p.none * 100)}%`;
</script>
<template>
  <section class="review-controls" aria-labelledby="review-conditions">
    <div class="review-controls-head">
      <h2 id="review-conditions">계약 조건</h2>
      <span
        >USD / GPU·시간
        <button type="button" class="mft-open" id="mfsTour" @click="$emit('tour')" :disabled="running">
          사용 방법 보기
        </button></span
      >
    </div>
    <div class="review-fields" :inert="running">
      <fieldset class="mfc-group">
        <legend>GPU 모델</legend>
        <div class="mfc-seg mfs-seg3">
          <button
            type="button"
            v-for="id in MODEL_IDS"
            :key="id"
            :data-model="id"
            :aria-pressed="form.model === id"
            @click="$emit('model', id)"
          >
            {{ id }}
          </button>
        </div>
      </fieldset>
      <fieldset class="mfc-group">
        <legend>계약 기간</legend>
        <div class="mfc-seg">
          <button
            type="button"
            v-for="m in [36, 60]"
            :key="m"
            :data-term="m"
            :aria-pressed="form.months === m"
            @click="$emit('term', m)"
          >
            {{ m / 12 }}년
          </button>
        </div>
      </fieldset>
      <label class="review-price"
        >시간당 제안가 ($)<input id="mfsPrice" inputmode="decimal" v-model.number="form.price"
      /></label>
      <fieldset class="mfc-group">
        <legend>가격 인하 예상 시점</legend>
        <div class="mfc-seg mfs-seg3">
          <button
            type="button"
            v-for="(preset, key) in PRESETS"
            :key="key"
            :data-preset="key"
            :aria-pressed="ctx.PRESET === key"
            @click="applyPreset(preset)"
            :title="presetTitle(preset)"
          >
            {{ preset.label }}
          </button>
        </div>
      </fieldset>
      <button type="button" class="mfc-run" id="mfsRun" @click="$emit('run')" :disabled="running">
        {{ running ? '계산 중…' : complete ? '다시 실행' : '시뮬레이션 실행' }}
        <span aria-hidden="true">{{ complete ? '↻' : '→' }}</span>
      </button>
    </div>
    <p class="mfs-preset-note">
      <b>가격 인하 예상 시점이란?</b> <span id="mfsPresetNote">{{ analysis.presetNote() }}</span>
    </p>
    <div class="review-extras" :inert="running">
      <details name="mfs-extra" class="mf-settings">
        <summary>세부 설정 <span>수량 · 가동률 · 시나리오 수</span></summary>
        <div class="mfc-fields assumption-panel assumption-base">
          <div class="mfc-pair">
            <label>수량 (장)<input id="mfsGpus" type="number" min="1" step="1" v-model.number="form.gpus" /></label
            ><label
              >가동률 (%)<input id="mfsUtil" type="number" min="1" max="100" step="any" v-model.number="form.util"
            /></label>
          </div>
          <div class="mf-setting-fields">
            <label
              >계산할 시나리오 수<select id="mfsPaths" v-model.number="form.count">
                <option v-for="n in [1000, 2000, 5000]" :key="n" :value="n">
                  {{ n.toLocaleString() }}개
                </option></select
              ><small
                >시나리오가 적으면 빨리 끝나지만 결과가 조금씩 흔들립니다. 보고용 수치는 5,000개 기준으로
                쓰세요.</small
              ></label
            >
          </div>
        </div>
      </details>
      <details name="mfs-extra" class="mf-settings mfs-adv">
        <summary>가격 변동 가정 <span>인하 시점·폭·없음 · 선상승 직접 입력</span></summary>
        <div class="mfc-fields assumption-panel assumption-market">
          <p class="mfs-help" id="mfsPresetHelp">{{ analysis.presetHelp() }}</p>
          <div class="assumption-group">
            <h3 class="mfs-lab"><b>언제 내려가나</b> · 지금부터 몇 개월 뒤</h3>
            <small class="mfs-help">{{ ctx.MD.when }}</small>
            <div class="mfs-tri3">
              <label>빠르면<input id="mfsT0" type="number" v-model.number="form.timing[0]" /></label
              ><label>가장 유력<input id="mfsT1" type="number" v-model.number="form.timing[1]" /></label
              ><label>늦으면<input id="mfsT2" type="number" v-model.number="form.timing[2]" /></label>
            </div>
            <label class="mfs-none"
              >계약 기간 안에 인하가 없는 경우 (%)<input
                id="mfsNone"
                type="number"
                min="0"
                max="100"
                v-model.number="form.noDrop"
              /><small
                >{{ ctx.MD.noneHelp }} 시나리오에 섞는 비율입니다. 미리 맞힐 수 있는 값이 아니므로, 결과의 '고정가
                계약이 불리해지는 조건'과 비교해 보세요.</small
              ></label
            >
          </div>
          <div class="assumption-group">
            <h3 class="mfs-lab"><b>얼마나 내려가나</b> · 지금 가격 대비 %</h3>
            <small class="mfs-help">{{
              ctx.MD.size ||
              '기본값은 B300→베라루빈 성능당 가격 차이(35~49%)에서 잡은 값으로, ' +
                form.model +
                ' 전용 근거가 아닙니다. 팀 판단에 맞게 바꿔서 돌려 보세요.'
            }}</small>
            <div class="mfs-tri3">
              <label>작으면<input id="mfsS0" type="number" v-model.number="form.size[0]" /></label
              ><label>가장 유력<input id="mfsS1" type="number" v-model.number="form.size[1]" /></label
              ><label>크면<input id="mfsS2" type="number" v-model.number="form.size[2]" /></label>
            </div>
          </div>
          <div class="assumption-group">
            <h3 class="mfs-lab"><b>그 전에 먼저 오르나</b> · 확률과 상승 폭</h3>
            <small class="mfs-help">{{ ctx.MD.rise }}</small>
            <div class="mfs-tri3">
              <label>오를 확률 %<input id="mfsUpP" type="number" v-model.number="form.riseChance" /></label
              ><label>상승 폭 %<input id="mfsUpM" type="number" v-model.number="form.riseLikely" /></label
              ><label>최대 상승 %<input id="mfsUpX" type="number" v-model.number="form.riseMax" /></label>
            </div>
          </div>
          <small class="mfs-help mfs-help-box"
            >가격 인하 전 상승 확률과 계약 기간 중 가격이 내려가지 않을 확률은 시뮬레이션의 초기 가정입니다.
            예상하는 시장 상황에 맞춰 값을 조정하면 고정가 계약의 유불리가 어떻게 달라지는지 확인할 수
            있습니다.</small
          >
        </div>
      </details>
      <details name="mfs-extra" class="mf-settings" id="mfsIrrBox" ref="costPanel">
        <summary>수익성(IRR) 가정 <span>선택 · 원가를 넣으면 IRR 비교</span></summary>
        <div class="mfc-fields assumption-panel assumption-irr">
          <label
            >초기 투자금 (USD · {{ form.gpus }}장 전체)<input
              id="mfsInv"
              ref="investment"
              type="number"
              min="0"
              step="any"
              v-model.number="form.inv"
              @input="form.exampleCost = false"
          /></label>
          <label
            >연간 현금 운영비 (USD)<input
              id="mfsOpex"
              type="number"
              min="0"
              step="any"
              v-model.number="form.opex"
              @input="form.exampleCost = false"
            /><small>전력·상면·인건비 등 매년 나가는 현금 비용입니다.</small></label
          >
          <div class="mfc-pair">
            <label
              >말기 잔존가치 (USD)<input
                id="mfsSalv"
                type="number"
                min="0"
                step="any"
                v-model.number="form.salvage"
                @input="form.exampleCost = false" /></label
            ><label
              >목표 IRR (%)<input
                id="mfsTgt"
                type="number"
                step="any"
                v-model.number="form.target"
                @input="form.exampleCost = false"
            /></label>
          </div>
          <button v-if="Number(investmentStore.irr.fields.initial) > 0" type="button"
            id="mfsIrrLoad" class="mfs-link mfs-irr-load" @click="importIrrAssumptions">
            원가·IRR 화면에서 입력한 값 불러오기
          </button>
          <small class="mfs-help mfs-help-box" id="mfsIrrEx" v-if="form.exampleCost"
            ><b>예시값</b> 원가·제안가 시뮬레이션 기본 가정을 GPU <span id="mfsIrrExN">{{ form.gpus }}</span
            >장으로 환산했습니다. 투자금 = 장비 구매비 {{ LEASE.gpuPrice.toLocaleString() }}/장 · 운영비 = 상면
            이용료·전기료·기타 운영비 GPU 1장당 연
            {{ Math.round((EX_PER_GPU.opex * LEASE.fx) / 1e4).toLocaleString() }}만 원 ÷
            {{ LEASE.fx.toLocaleString() }}원 = {{ Math.round(EX_PER_GPU.opex).toLocaleString() }}/장 · 잔존가치
            0원(같은 앱 가정). 목표 IRR 12%는 원가 화면에 대응값이 없는 예시라 사내 기준으로 바꾸세요. 가동률은 이
            화면 값({{ form.util }}%)을 씁니다(원가 화면 예시는 80%).</small
          >
          <small class="mfs-help mfs-help-box"
            >분석 기간은 계약 기간({{ ctx.YR }}년)과 같고, 원가·IRR 화면과 같은 연 단위 현금흐름으로 계산합니다.
            비워 두면 IRR은 계산하지 않습니다.</small
          >
        </div>
      </details>
    </div>

    <div class="review-progress" id="mfsProg" role="status" :class="{ 'is-on': running, 'is-error': error }">
      <div class="mfs-bar"><i id="mfsBar" :style="{ width: (progress / form.count) * 100 + '%' }"></i></div>
      <span id="mfsProgN">{{
        progress ? progress.toLocaleString() + ' / ' + form.count.toLocaleString() : ''
      }}</span
      ><span id="mfsProgMsg">{{ message }}</span>
    </div>
  </section>
</template>
