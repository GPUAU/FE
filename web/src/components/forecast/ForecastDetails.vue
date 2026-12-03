<script setup>
import { ref, computed } from 'vue';
import ForecastRisk from './ForecastRisk.vue';
import { money, termsBase, rank, ym, dw, pct } from './forecast-engine.js';
const props = defineProps(['ctx', 'acc', 'analysis', 'history', 'results', 'periods', 'running']);
defineEmits(['tier', 'term', 'export', 'cost-input']);
const tab = ref('cmp');
const guard = computed(() => props.analysis.guard(props.ctx.CONTRACT));
const tiers = computed(() =>
  props.ctx.TIERS.map((t) => ({ ...t, base: termsBase(t, props.ctx.M), sim: props.results[t.id]?.sim })),
);
</script>
<template>
  <section class="mfs-detail">
    <div class="mfs-tabs" role="tablist" aria-label="상세 분석">
      <button
        v-for="[id, name] in [
          ['cmp', '3년·5년 비교'],
          ['tier', '사업자 유형별 비교'],
          ['risk', '리스크·수익성'],
        ]"
        :key="id"
        type="button"
        role="tab"
        :data-tab="id"
        :aria-selected="tab === id"
        @click="tab = id"
      >
        {{ name }}
      </button>
    </div>
    <div class="mfs-panel" data-panel="cmp" v-if="tab === 'cmp'">
      <div class="mfc-table-heading">
        <h3>계약 기간 비교 · 3년 vs 5년</h3>
        <small>네오클라우드 기준 · 계약 기간별 개별 산출</small>
      </div>
      <div class="mf-table-wrap">
        <table>
          <thead>
            <tr>
              <th
                v-for="name in [
                  '계약 기간',
                  '제안가 (네오클라우드 시세 중앙값)',
                  '시장 단가 대비 (비싼 순)',
                  '매출 증감 중앙값',
                  '연평균',
                  '가장 불리한 10%',
                  '고정가 매출이 더 클 확률',
                ]"
                :key="name"
              >
                {{ name }}
              </th>
            </tr>
          </thead>
          <tbody id="mfsTermRows">
            <tr
              v-for="m in [36, 60]"
              :key="m"
              :data-term="m"
              :class="{ 'is-selected': ctx.M === m }"
              @click="!running && $emit('term', m)"
              @keydown.enter="!running && $emit('term', m)"
              tabindex="0"
            >
              <td>
                <b>{{ m / 12 }}년</b> <small>{{ m }}개월 · {{ ym(m) }} 만료</small>
              </td>
              <td>{{ periods[m] ? money(periods[m].c) : '—' }}</td>
              <td>{{ periods[m] ? rank(periods[m].pos) : '—' }}</td>
              <td>{{ periods[m] ? dw(periods[m].g50) : '—' }}</td>
              <td>{{ periods[m] ? dw(periods[m].g50 / (m / 12)) : '—' }}</td>
              <td>{{ periods[m] ? dw(periods[m].g10) : '—' }}</td>
              <td>{{ periods[m] ? pct(periods[m].win) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mfc-table-foot">
        5년 제안가는 36개월 네오클라우드 시세 중앙값에 60개월 할인율(STN 기준, −13%)을 반영한
        환산값입니다.<template v-if="ctx.MODEL === 'B300'">
          2027년 AI 팩토리 가동 후 베라루빈 전환이 가능해진 뒤에도 B300 약정이 유지되는 기간을 함께
          검토하세요.</template
        >
      </p>
    </div>
    <div class="mfs-panel" data-panel="tier" v-else-if="tab === 'tier'">
      <div class="mfs-v-cell" id="mfsGuardCell" :data-k="guard.k">
        <div class="mfs-v-label">다른 사업자 견적과 비교<i>참고</i></div>
        <strong id="mfsGuard">{{ guard.t }}</strong>
        <div class="mfs-v-sub">
          <span v-for="text in guard.s.split(' · ')" :key="text">{{ text }}</span>
        </div>
      </div>
      <div class="mfc-table-heading mfs-gap">
        <h3>사업자 유형별 비교</h3>
        <small
          >모두 GPUaaS 사업자 · 운영 형태별로 나눔 · 제안가 {{ money(ctx.CONTRACT) }} 동일 적용 · 행 클릭 시 해당
          유형 기준으로 전환</small
        >
      </div>
      <div class="mf-table-wrap">
        <table>
          <thead>
            <tr>
              <th
                v-for="name in [
                  '사업자 유형',
                  '사례',
                  '시세 중앙값',
                  '제안가 − 시세',
                  '시장 단가 대비 (비싼 순)',
                  '매출 증감 중앙값',
                  '고정가 매출이 더 클 확률',
                ]"
                :key="name"
              >
                {{ name }}
              </th>
            </tr>
          </thead>
          <tbody id="mfsTierRows">
            <tr
              v-for="t in tiers"
              :key="t.id"
              :class="{ 'is-selected': ctx.TIER === t.id }"
              :data-tier="t.id"
              @click="!running && $emit('tier', t.id)"
              @keydown.enter="!running && $emit('tier', t.id)"
              tabindex="0"
            >
              <td>
                <b>{{ t.name }}</b> <small>{{ t.desc }}</small>
              </td>
              <td>{{ t.pts.length }}곳</td>
              <td>{{ money(t.base) }}</td>
              <td>{{ ctx.CONTRACT >= t.base ? '+' : '−' }}{{ money(Math.abs(ctx.CONTRACT - t.base)) }}</td>
              <td>{{ t.sim ? rank(t.sim.pos) : '—' }}</td>
              <td>{{ t.sim ? dw(t.sim.g50) : '—' }}</td>
              <td>{{ t.sim ? pct(t.sim.win) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div class="mfs-panel" data-panel="risk" v-else>
      <ForecastRisk
        :running="running"
        :ctx="ctx"
        :analysis="analysis"
        :acc="acc"
        :history="history"
        @export="$emit('export')"
        @cost-input="$emit('cost-input')"
      />
    </div>
  </section>
</template>
