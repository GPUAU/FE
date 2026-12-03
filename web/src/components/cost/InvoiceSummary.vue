<script setup>
import { computed } from 'vue';
import { ITEM_LABEL, MAPPER_LABEL, money, shortSummary, usd } from '../../lib/invoice.js';

const props = defineProps({ session: { type: Object, required: true } });
const draft = computed(() => props.session.draft || {});
const a = computed(() => props.session.assumptions || {});
const items = computed(() => props.session.final_items?.length ? props.session.final_items : draft.value.cost_items || []);
const matched = computed(() => draft.value.reconciliation?.matched);
</script>
<template>
  <aside class="ca-card ca-side" aria-label="확인된 내용">
    <h4>확인된 내용</h4>
    <dl v-if="draft.reconciliation" class="ca-group"><p>{{ session.docs?.length ? '문서' : '청구서' }}</p>
      <div class="ca-kv"><dt>분류</dt><dd>{{ MAPPER_LABEL[draft.mapper] || draft.mapper }}</dd></div>
      <div class="ca-kv"><dt>통화 · 기간</dt><dd>{{ draft.currency || '확인 필요' }} · {{ draft.period === 'YEAR' ? '연간' : '월' }}</dd></div>
      <div class="ca-kv"><dt>총액 대조</dt><dd><span :class="matched ? 'ca-ok' : 'ca-warn'">{{ matched === true ? '일치' : matched === false ? '불일치' : '대조 불가' }}</span></dd></div>
    </dl>
    <p v-else class="ca-desc ca-side-empty">분석이 끝나면 청구서 대조 결과, 원가 항목, 가정값이 여기에 차례로 정리됩니다.</p>
    <dl v-if="items.length" class="ca-group"><p>원가 항목 (연 환산)</p>
      <div v-for="(item, i) in items" :key="i" class="ca-kv"><dt>{{ ITEM_LABEL[item.item_type] || item.item_type }}</dt>
        <dd><span v-if="item.status === 'INCLUDED_IN_OTHER'" class="ca-muted">{{ ITEM_LABEL[item.included_in] || '' }}에 포함</span><span v-else-if="item.status === 'NOT_INCLUDED'" class="ca-warn">제외</span>
          <template v-else>{{ money(item.amount, item.currency) }}<small>/{{ item.period === 'ONE_TIME' ? '1회' : '년' }}</small></template></dd>
      </div>
    </dl>
    <dl v-if="a.confirmed" class="ca-group"><p>가정값</p>
      <div class="ca-kv"><dt>GPU</dt><dd>{{ a.model_name }} · {{ a.gpu_count }}장</dd></div>
      <div class="ca-kv"><dt>취득비</dt><dd>{{ money(a.acquisition_amount, a.acquisition_currency) }}</dd></div>
      <div class="ca-kv"><dt>가동률 · 마진</dt><dd>{{ Math.round(a.utilization * 100) }}% · {{ Math.round(a.target_rate * 100) }}%</dd></div>
    </dl>
    <dl v-if="session.simulation && session.step !== 'DONE'" class="ca-group"><p>결과</p>
      <div class="ca-kv"><dt>원가</dt><dd>{{ usd(session.simulation.hourlyCost) }}</dd></div>
      <div class="ca-kv"><dt>제안가</dt><dd><b>{{ usd(session.simulation.candidatePrice) }}</b></dd></div>
      <div v-if="session.market?.count" class="ca-kv"><dt>시장</dt><dd><span :title="session.market.position">{{ shortSummary(session.market.position) }}</span></dd></div>
    </dl>
    <details v-if="draft.llm" class="ca-llm"><summary>AI에 보낸 내용 보기</summary><p>{{ draft.llm.destination }} · {{ draft.llm.masked ? '금액·숫자·식별자 가림' : '가림 꺼짐' }}</p><pre>{{ draft.llm.sent }}</pre></details>
  </aside>
</template>
