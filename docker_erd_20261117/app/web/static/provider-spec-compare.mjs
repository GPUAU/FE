/* 사업자 비교: 두 상품 구성 비교표.
 * 서비스 기준인 'GPU 1장·시간당 단가'를 맨 위에 두고, 사양도 GPU 1장 기준으로 환산해
 * GPU 수가 다른 노드끼리도 같은 눈금으로 비교한다. 행마다 무엇이 얼마나 다른지 '차이' 열에 적는다. */

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const known = v => v != null && v !== '' && v !== 'unknown';
const text = v => (known(v) ? String(v) : null);
const usd = v => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (v, digits = 0) => v.toLocaleString('ko-KR', { maximumFractionDigits: digits });
const kst = v => {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' KST' : null;
};
const perGpu = (total, r) => { const t = num(total), g = num(r?.gpu_count); return t != null && g ? t / g : null; };
const commitment = r => (r.commitment_months ? `${r.commitment_months}개월` : '기간 약정 없음') + (known(r.payment_option) && !['해당 없음', 'NOT_APPLICABLE'].includes(r.payment_option) ? ` · ${r.payment_option}` : '');

/** 비교 행 정의. kind: price(낮을수록 유리, 강조) · number(수치 차이) · text(같음/다름) · time(시간 차이).
 *  affects: 단가 비교에 영향을 주는 조건 (비교 가능성 문장에 쓴다). */
export const SPEC_GROUPS = [
  { title: '가격', rows: [
    { key: 'price', label: 'GPU 1장·시간당 단가', kind: 'price', value: r => num(r.display_price), show: usd },
    { key: 'contract', label: '계약 상품', kind: 'text', affects: true, value: r => text(r.contract_product_type) },
    { key: 'commitment', label: '약정 / 선납', kind: 'text', affects: true, value: r => commitment(r) }
  ] },
  { title: '구성 · GPU 1장 기준', rows: [
    { key: 'model', label: 'GPU 모델', kind: 'text', affects: true, value: r => text(r.model_name) },
    { key: 'vram', label: 'GPU당 VRAM', kind: 'number', unit: 'GB', affects: true, value: r => num(r.vram_gb_per_gpu), show: v => `${fmt(v)} GB` },
    { key: 'vcpu', label: 'GPU당 vCPU', kind: 'number', unit: 'vCPU', affects: true, value: r => perGpu(r.vcpu_count, r), show: v => `${fmt(v, 1)}개`,
      note: r => (num(r.vcpu_count) != null ? `노드 ${fmt(num(r.vcpu_count))}개` : '') },
    { key: 'ram', label: 'GPU당 RAM', kind: 'number', unit: 'GB', affects: true, value: r => perGpu(r.ram_gb, r), show: v => `${fmt(v, 1)} GB`,
      note: r => (num(r.ram_gb) != null ? `노드 ${fmt(num(r.ram_gb))} GB` : '') },
    { key: 'interconnect', label: '내부 연결', kind: 'text', affects: true, value: r => text(r.intra_node_interconnect) },
    { key: 'node', label: '노드 GPU 수 / 시스템', kind: 'text', value: r => (num(r.gpu_count) != null ? `${fmt(num(r.gpu_count))}장` : '미확인') + (text(r.system_type) ? ` · ${r.system_type}` : '') }
  ] },
  { title: '위치 · 자료', rows: [
    { key: 'product', label: '상품명', kind: 'text', value: r => text(r.original_product_name) },
    { key: 'region', label: '리전 / 국가', kind: 'text', value: r => [text(r.region_code), text(r.country_code)].filter(Boolean).join(' / ') || null },
    { key: 'collected', label: '수집 시각', kind: 'time', value: r => (Number.isFinite(Date.parse(r.collected_at)) ? Date.parse(r.collected_at) : null), show: v => kst(new Date(v).toISOString()) }
  ] }
];

/** 한 행의 두 값과 차이. state: same · diff · missing */
export function compareRow(row, picked, names) {
  const values = picked.map(r => (r ? row.value(r) : null));
  const shown = values.map(v => (v == null ? null : row.show ? row.show(v) : String(v)));
  const notes = picked.map(r => (r && row.note ? row.note(r) : ''));
  if (values.some(v => v == null)) return { values, shown, notes, state: 'missing', diff: '비교 불가', better: null };
  const [a, b] = values;
  if (row.kind === 'text') return a === b ? { values, shown, notes, state: 'same', diff: '같음', better: null } : { values, shown, notes, state: 'diff', diff: '다름', better: null };
  const gap = a - b;
  if (row.kind === 'time') {
    const hours = Math.abs(gap) / 36e5;
    return hours < 1 ? { values, shown, notes, state: 'same', diff: '같은 회차', better: null }
      : { values, shown, notes, state: 'diff', diff: `${hours < 48 ? `${Math.round(hours)}시간` : `${Math.round(hours / 24)}일`} 차이`, better: null, stale: hours >= 48 };
  }
  if (Math.abs(gap) < 1e-9) return { values, shown, notes, state: 'same', diff: '같음', better: null };
  const more = gap > 0 ? 0 : 1, less = 1 - more;
  if (row.kind === 'price') {
    const pct = values[more] ? Math.round((Math.abs(gap) / values[more]) * 100) : null;
    return { values, shown, notes, state: 'diff', diff: `${esc(names[less])} 쪽이 ${usd(Math.abs(gap))}${pct != null ? ` (${pct}%)` : ''} 낮음`, better: less };
  }
  const amount = Math.abs(gap);
  return { values, shown, notes, state: 'diff', diff: `${esc(names[more])} 쪽이 ${fmt(amount, 1)} ${esc(row.unit)} 많음`, better: null };
}

/** 표 위 한 줄: 단가 비교에 영향을 주는 조건 중 다른 것. */
export function comparability(picked) {
  if (picked.some(r => !r)) return { tone: 'missing', text: '두 상품이 모두 선택되어야 구성을 비교할 수 있습니다.' };
  const rows = SPEC_GROUPS.flatMap(g => g.rows).filter(r => r.affects);
  const results = rows.map(r => [r, compareRow(r, picked, ['', ''])]);
  const differ = results.filter(([, c]) => c.state === 'diff').map(([r]) => r.label);
  const unknown = results.filter(([, c]) => c.state === 'missing').map(([r]) => r.label);
  if (!differ.length && !unknown.length) return { tone: 'same', text: '단가에 영향을 주는 계약·구성 조건이 같습니다. GPU 1장·시간당 단가를 그대로 비교할 수 있습니다.' };
  const parts = [];
  if (differ.length) parts.push(`조건 ${differ.length}개가 다릅니다: ${differ.join(', ')}`);
  if (unknown.length) parts.push(`${unknown.length}개는 한쪽 자료가 없습니다: ${unknown.join(', ')}`);
  return { tone: differ.length ? 'diff' : 'missing', text: `${parts.join(' · ')}. 단가 차이를 같은 조건의 가격 차이로 보지 마세요.` };
}

export function renderSpecCompare(picked, names, { diffOnly = false } = {}) {
  const note = comparability(picked);
  const groups = SPEC_GROUPS.map(g => {
    const rows = g.rows.map(row => {
      const c = compareRow(row, picked, names);
      const cells = c.shown.map((v, i) => `<td${c.better === i ? ' data-better' : ''}>${v == null ? '<span class="pc-missing">자료 없음</span>' : esc(v)}${c.notes[i] ? `<small>${esc(c.notes[i])}</small>` : ''}</td>`).join('');
      return `<tr data-state="${c.state}"${row.key === 'price' ? ' data-key="price"' : ''}${c.stale ? ' data-stale' : ''}><th scope="row">${esc(row.label)}</th>${cells}<td class="pc-diff">${c.diff}</td></tr>`;
    }).join('');
    return `<tbody><tr class="pc-group"><th scope="rowgroup" colspan="4">${esc(g.title)}</th></tr>${rows}</tbody>`;
  }).join('');
  const differCount = SPEC_GROUPS.flatMap(g => g.rows).filter(row => compareRow(row, picked, names).state === 'diff').length;
  return `<p class="pc-verdict" data-tone="${note.tone}">${esc(note.text)}</p>
    <div class="pc-toolbar"><label class="pc-toggle"><input type="checkbox" id="rwPairDiffOnly" ${diffOnly ? 'checked' : ''}> 다른 항목만 보기 <span>${differCount}개</span></label></div>
    <div class="mv-tablebox" tabindex="0" role="region" aria-label="두 상품의 구성 비교"><table class="mv-table rw-spec-table pc-table${diffOnly ? ' pc-diff-only' : ''}">
      <thead><tr><th scope="col">비교 항목</th><th scope="col" data-side="0">${esc(names[0])}</th><th scope="col" data-side="1">${esc(names[1])}</th><th scope="col">차이</th></tr></thead>
      ${groups}</table></div>`;
}
