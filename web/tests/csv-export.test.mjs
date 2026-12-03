// 기존 app.js downloadCSV 테스트를 lib/format.js 의 csvText 에 맞춰 옮겼다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { csvText } from '../src/lib/format.js';

test('CSV exports preserve numeric signs and delimiters while storing external text as text', () => {
  const lines = csvText(['item', 'difference'],
    [[' =external text', '-5.25'], ['ACME, GPU', 0], ['＠an external label', null]]).replace(/^﻿/, '').split('\n');
  assert.deepEqual(lines, ['item,difference', "' =external text,-5.25", '"ACME, GPU",0', "'＠an external label,"]);
});
