<script setup>
import { money } from './forecast-engine.js';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

const props = defineProps({ ctx: { type: Object, required: true }, from: { type: String, default: '' } });
const emit = defineEmits(['close']);
const steps = [
  ['이 화면은 무엇을 보여주나요?', ''],
  [
    '① 계약 조건을 넣습니다',
    '.review-fields .mfc-group:nth-of-type(1), .review-fields .mfc-group:nth-of-type(2), .review-price',
  ],
  ['② 가격이 언제쯤 내릴지 고릅니다', '[data-preset]'],
  ['', '#mfsRun'],
  ['④ 결과에서 확인하는 세 가지', '.review-baseline, .mfs-verdict'],
];
const successors = { H100: 'B200·B300', B200: 'B300·베라루빈', B300: '베라루빈' };
const paths = [
  [30, 40],
  [44, 38],
  [58, 62],
  [70, 52],
  [86, 70],
  [96, 46],
  [110, 84],
  [124, 58],
  [140, 76],
  [160, 40],
];
const step = ref(0);
const card = ref(null);
const nextButton = ref(null);
const skipButton = ref(null);
const spot = ref(null);
const position = ref({});
const selector = computed(() => steps[step.value][1]);
let previousFocus;
let frame;
function targets() {
  const root = document.getElementById('v-forecast');
  return root && selector.value
    ? [...root.querySelectorAll(selector.value)].filter((el) => el.getClientRects().length)
    : [];
}
function place() {
  if (!card.value) return;
  const width = Math.min(420, window.innerWidth - 24);
  const height = card.value.offsetHeight;
  const bounds = targets().map((el) => el.getBoundingClientRect());
  if (!bounds.length) {
    spot.value = null;
    position.value = {
      width: width + 'px',
      left: (window.innerWidth - width) / 2 + 'px',
      top: Math.max(24, (window.innerHeight - height) / 2) + 'px',
    };
    return;
  }
  const left = Math.min(...bounds.map((r) => r.left)) - 8;
  const top = Math.min(...bounds.map((r) => r.top)) - 8;
  const right = Math.max(...bounds.map((r) => r.right)) + 8;
  const bottom = Math.max(...bounds.map((r) => r.bottom)) + 8;
  spot.value = { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' };
  const below = bottom + 12;
  const above = top - 12 - height;
  const cardTop =
    below + height < window.innerHeight - 12
      ? below
      : above > 12
        ? above
        : Math.max(12, window.innerHeight - height - 12);
  position.value = {
    width: width + 'px',
    left: Math.min(Math.max(12, left), window.innerWidth - width - 12) + 'px',
    top: cardTop + 'px',
  };
}
function schedule() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(place);
}
async function showStep() {
  await nextTick();
  if (!card.value) return;
  targets()[0]?.scrollIntoView({ block: 'center', behavior: 'instant' });
  nextButton.value?.focus({ preventScroll: true });
  schedule();
}
function next() {
  if (step.value === steps.length - 1) emit('close');
  else step.value++;
}
function keyboard(event) {
  if (event.key === 'Escape') emit('close');
  else if (event.key === 'ArrowRight') next();
  else if (event.key === 'ArrowLeft') step.value = Math.max(0, step.value - 1);
  else if (event.key === 'Tab') {
    const atEnd = !event.shiftKey && document.activeElement === nextButton.value;
    const atStart = event.shiftKey && document.activeElement === skipButton.value;
    if (!atEnd && !atStart) return;
    event.preventDefault();
    (atEnd ? skipButton.value : nextButton.value).focus();
  } else return;
  event.preventDefault();
}
watch(step, showStep);
onMounted(() => {
  previousFocus = document.activeElement;
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, true);
  document.addEventListener('keydown', keyboard);
  showStep();
});
onUnmounted(() => {
  cancelAnimationFrame(frame);
  window.removeEventListener('resize', schedule);
  window.removeEventListener('scroll', schedule, true);
  document.removeEventListener('keydown', keyboard);
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
});
</script>
<template>
  <Teleport to="body">
    <div class="mft" :class="{ 'is-center': !spot }" role="dialog" aria-modal="true" aria-labelledby="mftTitle">
      <div class="mft-spot" :hidden="!spot" :style="spot"></div>
      <div ref="card" class="mft-card" :style="position">
        <div class="mft-step">{{ step + 1 }} / {{ steps.length }}</div>
        <svg v-if="step === 0" viewBox="0 0 320 120" class="mft-art" aria-hidden="true">
          <line x1="10" y1="110" x2="310" y2="110" class="ax" />
          <path class="band" d="M60 46 L120 40 L180 58 L240 66 L300 70 L300 104 L240 98 L180 92 L120 70 L60 50 Z" />
          <path class="hist" d="M10 52 L30 48 L45 50 L60 46" />
          <path class="mid draw" d="M60 46 L90 44 L120 52 L150 74 L180 78 L240 84 L300 86" />
          <line class="fixed draw2" x1="60" y1="46" x2="300" y2="46" />
          <text x="250" y="40" class="lab">제안가(고정)</text>
          <text x="230" y="80" class="lab mute">시장 가격</text>
        </svg>
        <svg v-if="step === 1" viewBox="0 0 320 120" class="mft-art" aria-hidden="true">
          <rect x="20" y="22" width="80" height="30" rx="2" class="chip on" />
          <text x="60" y="42" class="lab c">{{ ctx.MODEL }}</text>
          <rect x="120" y="22" width="80" height="30" rx="2" class="chip on" />
          <text x="160" y="42" class="lab c">{{ ctx.YR }}년</text>
          <rect x="220" y="22" width="80" height="30" rx="2" class="chip" />
          <text x="260" y="42" class="lab c type">{{ ctx.CONTRACT > 0 ? money(ctx.CONTRACT) : '—' }}</text>
          <text x="160" y="90" class="lab c mute">모델 · 기간 · 시간당 제안가</text>
        </svg>
        <svg v-if="step === 2" viewBox="0 0 320 120" class="mft-art" aria-hidden="true">
          <line x1="10" y1="100" x2="310" y2="100" class="ax" />
          <path class="mid draw" d="M20 40 L120 40 L130 78 L300 80" />
          <rect x="100" y="16" width="60" height="18" rx="2" class="tag" />
          <text x="130" y="29" class="lab c w">신모델 출시</text>
          <text x="130" y="113" class="lab c mute">이 시점이 언제쯤일지 고릅니다</text>
          <line x1="130" y1="36" x2="130" y2="100" class="tick" />
        </svg>
        <svg v-if="step === 3" viewBox="0 0 320 120" class="mft-art" aria-hidden="true">
          <line x1="10" y1="110" x2="310" y2="110" class="ax" />
          <path
            v-for="([time, value], i) in paths"
            :key="i"
            class="fan"
            :style="{ animationDelay: i * 0.12 + 's' }"
            :d="`M20 44 L${time + 20} 44 L${time + 40} ${value + 10} L300 ${value + 14}`"
          />
          <line class="fixed" x1="20" y1="44" x2="300" y2="44" />
          <text x="160" y="24" class="lab c">미래 가격 경로 {{ ctx.N.toLocaleString() }}개</text>
        </svg>
        <svg v-if="step === 4" viewBox="0 0 320 120" class="mft-art" aria-hidden="true">
          <rect x="20" y="40" width="280" height="10" class="bar" />
          <rect x="20" y="40" width="280" height="10" class="barfill" />
          <circle cx="250" cy="45" r="7" class="pin" />
          <text x="250" y="30" class="lab c">예: 유리</text>
          <text x="20" y="70" class="lab mute">불리</text>
          <text x="300" y="70" class="lab mute" text-anchor="end">유리</text>
          <text x="160" y="102" class="lab c">괜찮은가 → 언제 불리해지나 → 오르면 어떻게 손실?</text>
        </svg>
        <h3 id="mftTitle">{{ step === 3 ? `③ 실행하면 미래 가격을 ${ctx.N.toLocaleString()}번 그려 봅니다` : steps[step][0] }}</h3>
        <p v-if="step === 0">
          지금 단가로 {{ ctx.MODEL }} GPU를 3년·5년 <b>고정 계약</b>했을 때, 앞으로의 <b>시장 가격</b>보다 비싸게 받는
          건지 싸게 받는 건지 판정합니다. 신모델이 나오면 시장 가격은 내려가지만 계약 단가는 그대로이기 때문입니다.
        </p>
        <p v-else-if="step === 1">
          GPU 모델, 계약 기간, 시간당 제안가를 정합니다.
          <template v-if="props.from"
            >{{ props.from }} 다른 단가를 보고 싶으면 바꿔 넣으세요.</template
          ><template v-else
            >제안가 칸에는 비교 사업자 시세 중앙값이 미리 들어 있으니, 검토할 단가가 있으면 바꿔 넣으세요.</template
          >
        </p>
        <p v-else-if="step === 2">
          신모델({{ successors[ctx.MODEL] || '후속 모델' }})이 나오면 {{ ctx.MODEL }} 가격이 내려갑니다. 가장 그럴듯한
          시점을 3·6·12개월 중에서 고르면, 그보다 빠르거나 늦게 내리는 경우와 계약 기간 내내 안 내리는 경우까지 함께
          따져 봅니다.
        </p>
        <p v-else-if="step === 3">
          인하 시점·폭과 매달의 등락을 조금씩 다르게 뽑아 앞으로 {{ ctx.M }}개월 시장 가격 경로를 {{ ctx.N.toLocaleString() }}개 만들고, 각
          경로의 평균 시장 가격을 제안가와 비교합니다.
        </p>
        <p v-else>
          <span class="mft-q"
            ><b>① 이 단가로 장기 계약을 맺어도 괜찮은가</b
            ><small
              >계약 기간 동안 시장 가격이 움직이는 범위와 비교해, 이 단가가 시장보다 높게 유지되는지 봅니다.</small
            ></span
          >
          <span class="mft-q"
            ><b>② 어떤 상황이 오면 불리해지는가</b
            ><small
              >예: 신모델 공급이 늦어 가격이 오래 안 내려가는 경우. 이게 걱정되면 단가를 올리거나, 계약 기간을 줄이거나,
              중간에 가격을 다시 정하는 조항을 넣을지 판단합니다.</small
            ></span
          >
          <span class="mft-q"
            ><b>③ 가격이 오르면 손실이 어떻게 생기는가</b
            ><small
              >시장 가격이 올라도 계약 단가는 그대로라, 같은 GPU를 시장가에 팔았을 때보다 매출이 줄어듭니다. 원가를
              넣으면 그때도 수익률(IRR)이 목표를 지키는지, 실제 적자인지 확인할 수 있습니다.</small
            ></span
          >
        </p>
        <div class="mft-actions">
          <button type="button" ref="skipButton" class="mft-skip" data-t="skip" @click="emit('close')">건너뛰기</button>
          <span>
            <button v-if="step" type="button" class="mft-prev" data-t="prev" @click="step--">이전</button>
            <button type="button" ref="nextButton" class="mft-next" data-t="next" @click="next">
              {{ step === steps.length - 1 ? '시작하기' : '다음' }}
            </button>
          </span>
        </div>
      </div>
    </div>
  </Teleport>
</template>
