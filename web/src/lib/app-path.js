// 화면 주소 규칙. 라우터(router.js)는 경로 주소(/home)를 쓰고, 예전 해시 주소는 여기서 경로로 바꾼다.

// 예전 해시 주소의 첫 마디 (#home, #catalog/…, #users …). 그 밖의 해시(#content 등)는 문서 안 이동이다.
const LEGACY_HASH_TOPS = new Set([
  'home', 'catalog', 'compare', 'dashboard', 'trend', 'cost', 'discounts', 'forecast', 'agent', 'qa', 'data',
  'users', 'db', 'admin-inquiries',
]);

/** 예전 해시 주소 → 경로. '#/catalog/gpu/H100?x=1', '#catalog/gpu/H100?x=1' → '/catalog/gpu/H100?x=1'. 화면 주소가 아니면 null. */
export function legacyHashToPath(hash) {
  if (!hash || hash === '#') return null;
  if (hash.startsWith('#/')) return hash.slice(1);
  const path = '/' + hash.slice(1);
  return LEGACY_HASH_TOPS.has(path.slice(1).split(/[/?]/)[0]) ? path : null;
}

/** 이 앱이 화면으로 여는 경로인가. 프록시(/api/, /agent/, /query/)·정적 파일은 아니다. Copilot 화면 /agent 는 화면이다. */
export function isAppPath(pathname) {
  return !/^\/(?:api|agent|query|static|assets|app)\/|^\/public-data\/?$/.test(pathname) && !/\.[a-z0-9]+$/i.test(pathname);
}
