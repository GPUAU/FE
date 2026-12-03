// 카탈로그 화면에서 고른 조건을 화면을 떠났다 돌아와도 유지한다 (기존 RW.catalogScopes / priceScopes / trendChoices).
import { reactive } from 'vue';

export const catalogState = reactive({
  index: { tab: 'models', q: '', term: 'on_demand', provider: 'ALL', sort: 'name', page: 0, country: 'ALL', region: 'ALL' },
  scopes: {},      // 'provider/<id>' → 필터
  priceScopes: {}, // 모델 → 상품 조건 비교 필터
  trendChoices: {}, // 모델 → {months, payment}
});
