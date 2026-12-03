<script setup>
import { computed } from 'vue';
import { CELL_STATUS, cellValue, sheetRows } from '../../lib/invoice-report.js';

const props = defineProps({ session: { type: Object, required: true } });
const rows = computed(() => sheetRows(props.session));
const changes = computed(() => rows.value.filter(row => row.change));
</script>

<template>
  <details v-if="session.sheet?.cells" class="ca-sheet" open>
    <summary>원가 기준표 <span v-if="changes.length" class="ca-sheet-changed">담당자 수정 {{ changes.length }}칸</span></summary>
    <p v-if="changes.length" class="ca-sheet-change-note" role="status">담당자가 문서 값을 고친 칸: {{ changes.map(row => row.label + ' ' + row.original + ' → ' + row.fixed).join(', ') }}. 원가와 제안가는 고친 값으로 계산했습니다.</p>
    <ul v-if="session.sheet.notices?.length" class="ca-sheet-notices" role="alert"><li v-for="(notice, i) in session.sheet.notices" :key="i">{{ notice }}</li></ul>
    <div class="ca-sheet-wrap">
      <table>
        <thead><tr><th>칸</th><th>값</th><th>상태</th><th>출처</th><th>메모</th></tr></thead>
        <tbody>
          <tr v-for="row in rows" :key="row.cell.key" :data-status="row.cell.status" :data-changed="row.change ? '' : null">
            <th scope="row">{{ row.label }} <span v-if="!row.change && session.sheet_answers?.[row.cell.key]" class="ca-tag">담당자 확인</span></th>
            <td>
              <template v-if="row.change"><b class="ca-changed">{{ row.fixed }}</b><small>문서 값 <s>{{ row.original }}</s></small></template>
              <template v-else-if="row.cell.status === 'conflict'"><template v-for="(candidate, i) in row.cell.candidates" :key="i">{{ i ? ' · ' : '' }}{{ candidate.text }} <small>({{ candidate.doc }})</small></template></template>
              <template v-else>{{ cellValue(row.cell) }}</template>
            </td>
            <td><span class="ca-cell-status">{{ row.change ? '담당자 수정' : CELL_STATUS[row.cell.status] || row.cell.status }}</span></td>
            <td>
              <template v-if="row.documents.length"><span v-for="doc in row.documents" :key="doc" class="ca-doc">{{ doc }}</span></template><template v-else>—</template>
              <small v-if="row.cell.grade">{{ row.cell.grade }}</small>
            </td>
            <td :class="row.change ? 'ca-changed-note' : 'ca-muted'">
              <template v-if="row.change">가정값 확인에서 {{ row.original }} → {{ row.fixed }}로 수정. 원가 계산에는 고친 값을 썼습니다.<small v-if="row.cell.note">{{ row.cell.note }}</small></template>
              <template v-else>{{ row.cell.note }}</template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>
