import test from 'node:test';
import assert from 'node:assert/strict';
// 기존 static/fx-header.js summary 테스트. 머리글 팝오버 자체는 HeaderFx.vue 컴포넌트가 맡는다.
import { headerSummary } from '../src/lib/fx.js';
const quote = { status: 'available', rate: { rate: 1337.312345, reference_date: '2026-11-23' }, warnings: [], stale: false };

test('header rounds only the compact label, retaining exact quote in its accessible description', () => {
  const data = headerSummary(quote, null, false);
  assert.equal(data.value, '1,337.31원');
  assert.match(data.description, /1,337.312345/);
  assert.match(data.description, /2026-11-23/);
  assert.equal(quote.rate.rate, 1337.312345);
});
test('manual assumptions, stale quotes and previous-date warnings remain identifiable', () => {
  assert.equal(headerSummary(quote, 1400, false).status, '직접 입력');
  assert.match(headerSummary(quote, 1400, false).description, /사용자 가정/);
  assert.doesNotMatch(headerSummary(quote, 1400, false).description, /2026-11-23/);
  assert.equal(headerSummary({ ...quote, stale: true }, null, false).status, '오래된 공시');
  assert.equal(headerSummary({ ...quote, warnings: ['이전 공시일'] }, null, false).status, '기준일 확인');
});
test('failed, missing and loading rates never display zero or a fabricated quote', () => {
  assert.equal(headerSummary({ status: 'failed' }, null, false).value, '조회 실패');
  assert.equal(headerSummary({ status: 'unavailable' }, null, false).value, '미확보');
  assert.equal(headerSummary(null, null, true).value, '조회 중');
  assert.equal(headerSummary({ status: 'failed' }, 1400, false).value, '1,400원');
  assert.equal(headerSummary(quote, null, true).status, '조회 중');
});
