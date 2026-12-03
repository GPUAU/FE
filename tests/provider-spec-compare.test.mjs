import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPEC_GROUPS, compareRow, comparability, renderSpecCompare } from '../docker_erd_20261117/app/web/static/provider-spec-compare.mjs';

const base = { model_name: 'B300', display_price: 13.8, contract_product_type: 'ON_DEMAND', commitment_months: null, payment_option: null,
  gpu_count: 8, system_type: 'HGX', vram_gb_per_gpu: 288, vcpu_count: 192, ram_gb: 2048, intra_node_interconnect: 'NVLink 5',
  original_product_name: 'p6-b300.48xlarge', region_code: 'us-east-1', country_code: 'US', collected_at: '2026-12-03T01:00:00Z' };
const row = key => SPEC_GROUPS.flatMap(g => g.rows).find(r => r.key === key);
const names = ['AWS', 'Oracle'];

test('price row names the cheaper side with amount and percent', () => {
  const c = compareRow(row('price'), [base, { ...base, display_price: 11.5 }], names);
  assert.equal(c.state, 'diff');
  assert.equal(c.better, 1);
  assert.equal(c.diff, 'Oracle 쪽이 $2.30 (17%) 낮음');
});

test('hardware is compared per GPU so nodes with different GPU counts line up', () => {
  const half = { ...base, gpu_count: 4, vcpu_count: 96, ram_gb: 1024 };
  assert.equal(compareRow(row('vcpu'), [base, half], names).state, 'same');
  assert.equal(compareRow(row('ram'), [base, half], names).state, 'same');
  const fewer = compareRow(row('vcpu'), [base, { ...base, vcpu_count: 128 }], names);
  assert.equal(fewer.diff, 'AWS 쪽이 8 vCPU 많음');
  assert.deepEqual(fewer.notes, ['노드 192개', '노드 128개']);
});

test('missing values are not compared and collection times report the gap', () => {
  assert.equal(compareRow(row('vram'), [base, { ...base, vram_gb_per_gpu: null }], names).diff, '비교 불가');
  const late = compareRow(row('collected'), [base, { ...base, collected_at: '2026-12-06T01:00:00Z' }], names);
  assert.equal(late.diff, '3일 차이');
  assert.equal(late.stale, true);
  assert.equal(compareRow(row('collected'), [base, base], names).diff, '같은 회차');
});

test('comparability lists only the conditions that affect the unit price', () => {
  assert.equal(comparability([base, { ...base, region_code: 'eu-west-1', display_price: 12 }]).tone, 'same');
  const note = comparability([base, { ...base, intra_node_interconnect: 'PCIe', commitment_months: 12 }]);
  assert.equal(note.tone, 'diff');
  assert.deepEqual(note.parts, [['다른 조건', '약정 / 선납, 내부 연결']]);
  assert.deepEqual(comparability([base, { ...base, vram_gb_per_gpu: null }]).parts, [['자료 없음', 'GPU당 VRAM']]);
  assert.equal(comparability([base, null]).tone, 'missing');
});

test('table marks differing rows, escapes values and supports the diff-only view', () => {
  const html = renderSpecCompare([base, { ...base, display_price: 11.5, original_product_name: '<b>x</b>' }], names, { diffOnly: true });
  assert.ok(html.includes('pc-diff-only') && html.includes('id="rwPairDiffOnly" checked'));
  assert.ok(html.includes('<tr data-state="diff" data-key="price">'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x</b>'));
  assert.ok(html.includes('<td data-better>$11.50'));
  assert.ok(html.includes('다른 항목만 보기 <span>2개</span>'));
  assert.ok(html.includes('<span><b>계약·구성 조건</b>동일</span>'));
});
