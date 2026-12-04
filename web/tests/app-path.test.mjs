import assert from 'node:assert/strict';
import test from 'node:test';
import { isAppPath, legacyHashToPath } from '../src/lib/app-path.js';

test('예전 해시 주소를 경로로 바꾼다', () => {
  assert.equal(legacyHashToPath('#/catalog/gpu/H100?provider=AWS'), '/catalog/gpu/H100?provider=AWS');
  assert.equal(legacyHashToPath('#/home'), '/home');
  assert.equal(legacyHashToPath('#/'), '/');
  assert.equal(legacyHashToPath('#catalog/gpu/H100'), '/catalog/gpu/H100');
  assert.equal(legacyHashToPath('#cost/manual'), '/cost/manual');
  assert.equal(legacyHashToPath('#forecast'), '/forecast');
  assert.equal(legacyHashToPath('#users'), '/users');
});

test('화면 주소가 아닌 해시는 그대로 둔다', () => {
  for (const hash of ['', '#', '#content', '#springFxResult']) assert.equal(legacyHashToPath(hash), null);
});

test('화면 경로와 프록시·정적 파일 경로를 가른다', () => {
  for (const p of ['/', '/home', '/agent', '/catalog/gpu/H100', '/cost/forecast', '/trend']) assert.equal(isAppPath(p), true, p);
  for (const p of ['/agent/v1/bills', '/query/v1/messages', '/api/v1/market/offers', '/static/img/a.png', '/assets/index-x.js', '/public-data', '/favicon.ico'])
    assert.equal(isAppPath(p), false, p);
});
