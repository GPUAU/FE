import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryHistory } from 'vue-router';
import { createSiteRouter, normalizeLegacyHash } from '../src/router.js';

const router = createSiteRouter(createMemoryHistory());

test('운영 북마크의 모델, 조건, 원가 탭 경로를 보존한다', () => {
  const url = normalizeLegacyHash('#catalog/models/B300?term=spot&provider=AWS');
  const { params, query } = router.resolve(url.slice(1));
  assert.deepEqual(params.rest, ['models', 'B300']);
  assert.equal(query.term, 'spot');
  assert.equal(query.provider, 'AWS');
  for (const [path, name] of [['/home', 'home'], ['/trend', 'trend'], ['/agent', 'agent'],
    ['/dashboard/general/aws-oracle', 'dashboard'], ['/discounts', 'discounts'],
    ['/cost', 'cost'], ['/cost/simulation', 'cost-simulation'], ['/cost/forecast', 'cost-forecast'],
    ['/bizcase', 'bizcase'], ['/decision', 'decision']]) {
    assert.equal(router.resolve(path).name, name, path);
  }
  assert.equal(router.resolve('/forecast').matched[0].redirect, '/cost/forecast');
  assert.equal(router.resolve('/cost/datacenter').matched[0].redirect, '/cost/simulation');
  assert.equal(router.resolve('/data').matched[0].redirect, '/trend');
  assert.equal(normalizeLegacyHash('#/cost/forecast'), null);
});
