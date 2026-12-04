// 사업자 비교 '리전 / 국가' 칸이 값이 없을 때 "null / null"로 보이던 결함(BUG-07) 회귀 테스트.
import assert from 'node:assert/strict';
import test from 'node:test';
import { regionCountryLabel } from '../src/lib/format.js';

test('region/country label shows 미확인 instead of null', () => {
  assert.equal(regionCountryLabel('uk-south1', 'GB'), 'uk-south1 / GB');
  assert.equal(regionCountryLabel(null, null), '미확인');
  assert.equal(regionCountryLabel(undefined, ''), '미확인');
  assert.equal(regionCountryLabel('fin-01', null), 'fin-01 / 미확인');
  assert.equal(regionCountryLabel(null, 'FI'), '미확인 / FI');
});
