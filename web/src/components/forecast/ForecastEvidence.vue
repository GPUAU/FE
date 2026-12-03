<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';

const props = defineProps({ ctx: { type: Object, required: true } });
const emit = defineEmits(['close']);
const ctx = computed(() => props.ctx);
const tiers = computed(() => ctx.value.TIERS.filter((tier) => tier.id !== 'all'));
const market = computed(() => {
  const model = ctx.value.MD;
  const prices = model.tiers.flatMap((tier) => tier.pts.map((point) => point[3]));
  return { min: Math.min(...prices), max: Math.max(...prices), count: prices.length, last: model.hist.at(-1) };
});
const money = (value) => '$' + value.toFixed(2);
const percent = (value) => Math.round(value * 100) + '%';
function factor(months) {
  const { M, TERM, F60 } = ctx.value;
  if (M === 60) return months === 60 ? 1 : TERM[months] * F60;
  return TERM[months];
}
function adjustedPrice(point) {
  const [, price36, , original, months] = point;
  return ctx.value.M === 60 ? (months === 60 ? original : price36 * ctx.value.F60) : price36;
}
const example = computed(() => tiers.value.flatMap((tier) => tier.pts).find((point) => point[4] !== ctx.value.M));
const reasons = {
  12: 'Avian B300 36개월 $4.65 ÷ 12개월 $5.45',
  24: 'Avian B300 36개월 $4.65 ÷ 24개월 $5.05',
  48: 'STN 베라루빈 36개월 $7.45 ÷ 48개월 $7.00',
  60: 'STN 베라루빈 36개월 $7.45 ÷ 60개월 $6.50',
};
const conversionRows = computed(() => {
  const fiveYears = ctx.value.M === 60;
  const periods = fiveYears ? [12, 24, 48, 36] : [12, 24, 48, 60];
  const note = 'STN 베라루빈 60개월 $6.50 ÷ 36개월 $7.45';
  return periods.map((months) => ({
    months,
    factor: factor(months),
    reason:
      months === 36
        ? note
        : reasons[months] + (fiveYears ? ', 이어서 × ' + ctx.value.F60.toFixed(3) + '(' + note + ')' : ''),
  }));
});
const historicalPrices = { 12: 6.875, 24: 6.9, 36: 5.7, 48: 5.36, 60: 5.31 };
const marketRatio = (months) => historicalPrices[36] / historicalPrices[months];
const ratioRows = computed(() =>
  [12, 24, 48, 60].map((months) => {
    const ratio = ctx.value.TERM[months];
    const observed = marketRatio(months);
    const diff = Math.abs(ratio / observed - 1);
    const verdict =
      diff < 0.02
        ? '거의 같음'
        : diff < 0.05
          ? '비슷함'
          : ratio > observed
            ? '지금 값이 더 높게 환산'
            : '지금 값이 더 낮게 환산';
    return { months, ratio, observed, verdict };
  }),
);
function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const validation = computed(() => {
  const { M, TIERS, F60, termPts } = ctx.value;
  const points = TIERS[0].pts;
  const current = median(termPts(points).map((row) => row[1]));
  const alternative = median(
    points.map(([, , , price, months]) => {
      if (M === 60 && months === 60) return price;
      return price * marketRatio(months) * (M === 60 ? F60 : 1);
    }),
  );
  const diff = Math.abs(alternative / current - 1);
  return {
    current,
    alternative,
    change: diff < 0.005 ? '차이 없음' : '약 ' + percent(diff) + (alternative < current ? ' 낮음' : ' 높음'),
  };
});

const panel = ref(null);
const closeButton = ref(null);
let previousFocus;
function keyboard(event) {
  if (event.key === 'Escape') emit('close');
  if (event.key !== 'Tab') return;
  const focusable = panel.value?.querySelectorAll('button, a[href]');
  if (!focusable?.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
onMounted(() => {
  previousFocus = document.activeElement;
  document.body.classList.add('mfs-noscroll');
  document.addEventListener('keydown', keyboard);
  closeButton.value?.focus({ preventScroll: true });
});
onUnmounted(() => {
  document.removeEventListener('keydown', keyboard);
  document.body.classList.remove('mfs-noscroll');
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
});
</script>

<template>
  <div class="mfs-drawer" id="mfsDrawer">
    <div class="mfs-drawer-bg" data-close @click="emit('close')"></div>
    <aside ref="panel" class="mfs-drawer-panel" role="dialog" aria-modal="true" aria-label="산출 근거 · 출처">
      <header>
        <h3>산출 근거 · 출처</h3>
        <button ref="closeButton" type="button" data-close @click="emit('close')">닫기 ✕</button>
      </header>
      <section v-if="ctx.MODEL === 'B300'">
        <h4>지금 시장 상황 <small>GetDeploying 집계 · 2026-11-28</small></h4>
        <div class="mfs-signal">
          <div>
            <span>B300 3년 예약가</span><strong>$4.65~7.69</strong><em>시간당 · 3년 직접 공개 (Avian ~ AWS)</em>
          </div>
          <div>
            <span>베라루빈 3년 예약가</span><strong>$7.45~7.67</strong
            ><em>STN · Runware 선주문 · 4·5년 약정을 3년으로 환산</em>
          </div>
          <div><span>성능당 가격</span><strong>B300 1.5~2배</strong><em>베라루빈이 35~49% 저렴</em></div>
          <div>
            <span>베라루빈 온디맨드</span><strong>0<small>개</small></strong
            ><em>15개 상품 중 선주문 10 · 대기·미표기 4 · 재고 1</em>
          </div>
        </div>
        <p>
          시간당으로는 베라루빈이 비싸지만 같은 연산량 기준으로는 B300이 더 비쌉니다. 베라루빈은 아직 선주문·대기 상태라
          수요가 B300에 몰리고 있습니다(B300 온디맨드 중앙값 최근 90일 +20%).
        </p>
      </section>
      <section v-else>
        <h4>
          지금 시장 상황 <small>GetDeploying 집계 · {{ ctx.MD.asOf }}</small>
        </h4>
        <div class="mfs-signal">
          <div>
            <span>{{ ctx.MODEL }} 장기 예약가</span><strong>{{ money(market.min) }}~{{ market.max.toFixed(2) }}</strong
            ><em>12개월 이상 약정 · 비교 사업자 {{ market.count }}곳 원 견적</em>
          </div>
          <div>
            <span>3년 약정 주간 중앙값</span><strong>{{ money(market.last[1]) }}</strong
            ><em>{{ market.last[0] }} · 사업자 {{ market.last[2] }}곳</em>
          </div>
        </div>
        <p>{{ ctx.MD.market.replace(/&lt;\/?b&gt;/g, '') }}. {{ ctx.MD.lead }}</p>
      </section>
      <section>
        <h4>
          비교 사업자 견적 <small>{{ ctx.MODEL }} 장기 예약가 · GPU 1장당 시간 요금 · {{ ctx.YR }}년 기준</small>
        </h4>
        <div class="mf-table-wrap mfs-src-table">
          <table>
            <thead>
              <tr>
                <th class="c-txt">사업자 유형</th>
                <th class="c-name">사업자</th>
                <th class="c-num">{{ ctx.YR }}년 기준가</th>
                <th class="c-num">원 견적</th>
                <th class="c-txt">상품 형태</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="tier in tiers" :key="tier.id">
                <tr v-for="(point, index) in tier.pts" :key="index">
                  <td v-if="index === 0" class="c-txt" :rowspan="tier.pts.length">
                    <b>{{ tier.name }}</b
                    ><small>{{ tier.id === 'gpuaas' ? '우리와 같은 유형' : tier.desc }}</small>
                  </td>
                  <td class="c-name">{{ point[0] }}</td>
                  <td class="c-num">
                    <b>{{ money(adjustedPrice(point)) }}</b>
                    <small v-if="point[4] !== ctx.M" class="mfs-conv">환산</small>
                  </td>
                  <td class="c-num">
                    {{ point[4] }}개월 <template v-if="point[4] === ctx.M">공개가</template
                    ><template v-else
                      >{{ money(point[3]) }}
                      <small class="mfs-conv-f">× {{ factor(point[4]).toFixed(3) }}</small></template
                    >
                  </td>
                  <td class="c-txt">{{ ctx.PEER_FORM[point[0]] || point[5] || '—' }}</td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <ul class="mfs-src-notes">
          <li>
            <b>환산 방법</b> 약정을 길게 할수록 단가가 내려가므로, 약정 기간이 다른 견적은 {{ ctx.YR }}년 약정 기준으로
            맞춘 뒤 비교합니다. 여러 기간의 가격을 함께 공개한 사업자의 가격 비율을 다른 사업자에도 적용합니다.
            <table class="mfs-conv-tbl">
              <thead>
                <tr>
                  <th>원 견적 기간</th>
                  <th>곱하는 값</th>
                  <th>근거</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in conversionRows" :key="row.months">
                  <td>{{ row.months }}개월 → {{ ctx.M }}개월</td>
                  <td>× {{ row.factor.toFixed(3) }}</td>
                  <td>{{ row.reason }}</td>
                </tr>
              </tbody>
            </table>
            <template v-if="example"
              >예: {{ example[0] }} {{ example[4] }}개월 {{ money(example[3]) }} × {{ factor(example[4]).toFixed(3) }} ≈
              <b>{{ money(adjustedPrice(example)) }}</b> ({{ ctx.YR }}년 기준)</template
            >
            <br /><small
              >한계: 한 사업자의 기간별 할인 구조를 다른 사업자에도 그대로 적용한 근사치입니다. 48·60개월 비율은 B300이
              아니라 STN의 베라루빈 가격에서 구했습니다.<template v-if="ctx.MODEL !== 'B300'">
                {{ ctx.MODEL }}에도 B300·베라루빈에서 구한 같은 비율을 씁니다.</template
              ></small
            >
          </li>
          <li v-if="ctx.MODEL === 'B300'">
            <b>환산 타당성 점검</b> 지금 비율을 시장 전체 비율과 비교했습니다. 시장 전체 비율은 GetDeploying B300
            약정가의 사업자 중앙값(2026-11-30: 12개월 $6.875 9곳 · 24개월 $6.9 6곳 · 36개월 $5.7 9곳 · 48개월 $5.36 4곳
            · 60개월 $5.31 3곳)으로 구했습니다.
            <table class="mfs-conv-tbl">
              <thead>
                <tr>
                  <th>환산</th>
                  <th>지금 쓰는 비율</th>
                  <th>시장 전체 비율</th>
                  <th>판단</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in ratioRows" :key="row.months">
                  <td>{{ row.months }} → 36개월</td>
                  <td>× {{ row.ratio.toFixed(3) }}</td>
                  <td>× {{ row.observed.toFixed(3) }}</td>
                  <td>{{ row.verdict }}</td>
                </tr>
              </tbody>
            </table>
            시장 전체 비율로 다시 환산하면 {{ ctx.TIERS[0].name }} 기준가가
            <b>{{ money(validation.current) }} → {{ money(validation.alternative) }}</b
            >({{ validation.change }})이 됩니다. 환산 방식을 바꿔도 기준가가 이 정도만 움직이므로 판정에 주는 영향은
            제한적입니다.<br /><small
              >한계: 시장 전체 중앙값도 기간마다 가격을 낸 사업자 구성이 달라 완전한 비교는 아닙니다.</small
            >
          </li>
          <li v-else>
            <b>환산 타당성 점검</b> {{ ctx.MODEL }}은 공개 데이터에서 약정 기간마다 가격을 낸 사업자 구성이 달라(예:
            H100은 12개월 중앙값보다 36개월 중앙값이 오히려 높음) 시장 전체 비율로 점검할 수 없습니다. B300·베라루빈에서
            구한 비율은 <b>검증 전 가정</b>이며, 실제 약정 이력이 쌓이면 보정합니다.
          </li>
          <li>
            <b>제외 항목</b>
            <template v-if="ctx.MODEL === 'B300'"
              >공개 시세 중 최저가인 Deep Infra(3년 $2.99)는 고객이 장비를 별도로 구매·소유하는 구조라 시간당 요금에
              하드웨어 비용이 빠져 있어 비교에서 제외했습니다.</template
            ><template v-else>약정 기간이 12개월 미만이거나 공개되지 않은 예약가는 뺐습니다.</template>
          </li>
        </ul>
      </section>
      <template v-if="ctx.MODEL === 'B300'">
        <section>
          <h4>하락 폭 근거 · 성능당 가격 <small>같은 사업자 · 같은 약정 · FP4 dense</small></h4>
          <div class="mf-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>사업자 · 약정</th>
                  <th>B300 시간당</th>
                  <th>베라루빈 시간당</th>
                  <th>B300 성능당</th>
                  <th>베라루빈 성능당</th>
                  <th>성능당 차이</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><b>Runware</b> <small>48개월</small></td>
                  <td>$3.66</td>
                  <td>$6.15</td>
                  <td>$0.27</td>
                  <td>$0.18</td>
                  <td><b class="mfs-down">−35%</b></td>
                </tr>
                <tr>
                  <td><b>STN</b> <small>60개월</small></td>
                  <td>$4.95</td>
                  <td>$6.50</td>
                  <td>$0.37</td>
                  <td>$0.19</td>
                  <td><b class="mfs-down">−49%</b></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            성능당 = 시간당 가격 ÷ GPU 1장의 FP4 dense PFLOPS (B300 13.5 · 베라루빈 35, NVIDIA 공개 사양). 베라루빈
            가격은 선주문 가격입니다.
          </p>
        </section>
        <section>
          <h4>하락 폭 근거 확인 <small>구모델 가격 하락률 · 0%에서 오른쪽일수록 많이 내림</small></h4>
          <div class="mfs-dropbar">
            <div class="mfs-db-plot">
              <span class="mfs-db-band" style="left: 63.64%; width: 25.45%"
                ><em>가정 범위 −35% ~ −49% · 성능당 가격 차이</em></span
              >
              <span class="mfs-db-dot" style="left: 80%"
                ><em>AWS H100 실제 인하 −44%<small>B200 출시 17일 후</small></em></span
              >
            </div>
            <div class="mfs-db-axis">
              <span v-for="v in [0, 10, 20, 30, 40, 50]" :key="v" :style="{ left: (v / 55) * 100 + '%' }"
                >{{ v ? '−' + v : 0 }}%</span
              >
            </div>
          </div>
          <p>
            분홍 띠는 시뮬레이션이 쓰는 B300 하락 폭 범위로, 같은 연산량 기준 베라루빈이 B300보다 싼 정도(35~49%)에서
            잡았습니다. AWS는 B200 인스턴스 출시(2025.05.15) 17일 뒤인 2025.06.01부터 H100(P5) 온디맨드 가격을 최대 44%
            내렸고, 이 실제 사례가 가정 범위 안에 들어옵니다.
          </p>
        </section>
        <section>
          <h4>베라루빈 판매 단계 <small>10개 사업자 15개 상품</small></h4>
          <div class="mfs-signal mfs-stage">
            <div>
              <span>온디맨드</span><strong>0<small>개</small></strong>
            </div>
            <div>
              <span>재고 있음</span><strong>1<small>개</small></strong>
            </div>
            <div>
              <span>선주문</span><strong>10<small>개</small></strong>
            </div>
            <div>
              <span>대기·미표기</span><strong>4<small>개</small></strong>
            </div>
          </div>
          <p>온디맨드 상품이 처음 잡히는 날이 가격 인하의 기준점(0개월)입니다.</p>
        </section>
      </template>
      <section v-else>
        <h4>
          인하 가정 기본값 <small>{{ ctx.MODEL }} 전용 근거 없음</small>
        </h4>
        <p>
          인하 시점({{ ctx.TIME_TRI[0] }}~{{ ctx.TIME_TRI[2] }}개월)·폭({{ percent(ctx.SIZE_TRI[0]) }}~{{
            percent(ctx.SIZE_TRI[2])
          }})·선상승 기본값은 B300→베라루빈 근거(같은 연산량 기준 베라루빈이 35~49% 저렴)로 잡은 값입니다.
          {{ ctx.MODEL }}의 후속 모델 공급 상황에 맞춰 '세부 시나리오 설정'에서 바꿔 돌려 보세요.<template
            v-if="ctx.MODEL === 'H100'"
          >
            참고로 AWS는 B200 인스턴스 출시(2025.05.15) 17일 뒤 H100(P5) 온디맨드 가격을 최대 44% 내린 적이
            있습니다.</template
          >
        </p>
      </section>
      <section>
        <h4>계산 방법</h4>
        <ol class="mfs-steps">
          <li>
            <b>월별 시장가 변동</b> {{ ctx.volModel() }} 온디맨드 공개 가격의 월별 중앙값(2025년 12월~2026년 11월)을
            사용합니다. 과거 월간 변화율에서 평균 추세를 빼고, 남은 등락을 다시 뽑아 각 시나리오의 월별 가격에
            반영합니다(등락 크기는 과거의 {{ Math.round(ctx.VOL * 100) }}%로 반영). 과거 등락 폭이 큰 모델일수록 같은
            조건에서 시뮬레이션 범위도 넓어집니다(추세를 뺀 월 변화율 표준편차 H100 3.7% · B300 5.4% · B200
            6.1%).<template v-if="ctx.volModel() !== ctx.MODEL">
              연결된 백엔드가 모델 선택을 지원하지 않아 이번 계산은 B300 이력을 썼습니다.</template
            >
          </li>
          <li>
            <b>가격 인하 시점과 폭</b> 시나리오마다 인하 전에 가격이 오르는 경우(기본 확률 {{ percent(ctx.P_UP) }}, 상승
            폭 {{ Math.round(ctx.UP_TRI[0] * 100) }}~{{ percent(ctx.UP_TRI[2]) }}, 3개월에 걸쳐 오른 뒤 인하 전까지
            유지)와 계약 기간 중 가격이 내려가지 않는 경우({{ percent(ctx.P_NONE) }})를 반영합니다. 인하가 있는
            시나리오에서는 {{ ctx.TIME_TRI[0] }}~{{ ctx.TIME_TRI[2] }}개월 사이에서 인하 시점을,
            {{ Math.round(ctx.SIZE_TRI[0] * 100) }}~{{ percent(ctx.SIZE_TRI[2]) }} 범위에서 인하 폭을 뽑습니다.
          </li>
          <li>
            <b>고정가 계약 판정</b> 시나리오마다 {{ ctx.M }}개월 평균 시장 단가를 구해 제안가와 비교합니다. 예를 들어
            제안가가 시나리오의 89%에서 평균 시장 단가보다 높았다면, 같은 수량과 시간으로 판매할 때 그 89%에서 고정가
            계약의 매출이 더 높습니다. 제안가가 평균 시장 단가 분포의 상위 25%에 들면 '매우 유리', 그 아래에서 중앙값
            이상이면 '유리', <b>중앙값 미만이면 '불리'</b>로 표시합니다.
          </li>
          <li>
            <b>시장가 판매 대비 매출 증감</b> 매달 <b>(고정 계약 단가 − 해당 월 시장 단가) × 월 판매 GPU·시간</b>을
            계산해 {{ ctx.M }}개월간 더합니다. GPU {{ ctx.GPUS }}장, 월 730시간, 가동률
            {{ Math.round(ctx.UTIL * 100) }}%라면 월 판매량은
            {{ Math.round(ctx.GPUS * 730 * ctx.UTIL).toLocaleString() }} GPU·시간입니다. 양수는 고정가 계약의 매출이 더
            높았다는 뜻이고, 음수는 시장가 판매의 매출이 더 높았다는 뜻입니다. 원가와 현재가치 할인은 반영하지 않습니다.
          </li>
          <li>
            <b>가격 데이터 출처</b> 차트 왼쪽은 팀이 수집한 {{ ctx.MODEL }} 약정가 이력을 보여줍니다. 팀 수집 이력이
            부족하면 GetDeploying의 {{ ctx.MODEL }} 3년 약정 주간 중앙값을 사용합니다. 시뮬레이션의 월별 등락은
            GetDeploying의 {{ ctx.volModel() }} 온디맨드 월별 중앙값으로 계산합니다.
            <a href="https://getdeploying.com/gpus" target="_blank" rel="noopener">GetDeploying GPU 가격 이력</a> ·
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>
          </li>
          <li>
            <b>결과 재현</b> 같은 가격 데이터, 계산 엔진 버전, 입력 조건, 시나리오 수, 난수 시드를 사용하면 같은 결과를
            얻습니다. 현재 설정은 {{ ctx.N.toLocaleString() }}개 시나리오, 시드 <code>{{ ctx.SEED }}</code
            >,
            <b
              >엔진 <code id="mfsEngine">{{ ctx.META?.algorithmVersion || '실행 후 표시' }}</code></b
            >입니다. 시나리오 수와 시드는 요약을 복사할 때 함께 기록됩니다.
          </li>
        </ol>
      </section>
    </aside>
  </div>
</template>
