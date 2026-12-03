# Vue 이전 결과

기존 바닐라 HTML/JS 사이트(`docker_erd_20261117/app/web/static/`)의 화면을 Vue 앱(`web/`)으로 옮긴 결과를 정리한다.
기준 시점: 2026-12-04, main `1e5139c`까지 반영.

## 1. 합의한 조건

| 항목 | 결정 |
|---|---|
| API | BE 코드에 있는 `/api/v1/*`만 쓴다. BE에 없는 예전 `/api/*`는 쓰지 않는다. |
| 로그인·관리자 | 이전하지 않는다 (로그인, 사용자, DB, QA, 문의 관리 등). |
| 그래프 | Chart.js `4.4.1` 고정. `web/src/lib/chart.js`를 거쳐 만든다 (기존 `chartBase()` 기본값). |
| 모양 | 기존 sk-ui 모양 그대로. 기존 CSS를 `web/src/styles/legacy.css`에서 전역으로 불러온다. |
| 상태 관리 | Pinia 없이 `web/src/stores/*.js`의 `reactive` 모듈 저장소. |

## 2. 화면별 결과

검증은 예전 화면과 새 화면을 **합성 로컬 데이터**로 띄워 Playwright 전체 화면 스크린샷을 픽셀 단위로 비교했다. 실제 운영 데이터로 확인한 것이 아니다.

| 화면 (주소) | 방식 | 비교 결과 |
|---|---|---|
| 홈 `#/home` | 템플릿 | 0px |
| Pricing Copilot `#/agent` | 템플릿 (`components/copilot/CopilotPanel.vue`, `stores/copilot.js`) | 0px |
| GPU 탐색·가격 비교 `#/catalog/...` | 템플릿 | 0px (H100 상세 포함) |
| 사업자 비교 `#/dashboard` | 템플릿 | 0px (조작 포함) |
| 가격 이력 `#/trend` | 템플릿 | 0px (조작 포함) |
| 계약 할인·견적 `#/discounts` | 템플릿 | 0px (예시 계산, 시장 탭, 벤치마크 필터) |
| 원가·제안가 › 청구서 분석 `#/cost` | 탭 틀은 템플릿, 본문은 **기존 모듈 감싸기** (`lib/legacy/cost-agent-ui.js`) | 0px (첫 화면, 탭 전환). 업로드 오류 문구는 아래 참고 |
| 원가·제안가 › 제안가 × 수익성 분석 `#/cost/simulation` | 탭 틀은 템플릿, 본문은 **기존 모듈 감싸기** (`lib/legacy/report-sensitivity-ui.js`, 그림자 DOM) | 0px (보고서 없음, 보고서 적용, 히트맵 단가 선택) |
| 원가·제안가 › 장기계약 시뮬레이션 `#/cost/forecast` | 탭 틀은 템플릿, 본문은 **기존 모듈 감싸기** (`lib/legacy/contract-scenario.js`). 예전 `#/forecast`는 이 탭으로 넘어간다 | 0px (첫 화면, 둘러보기, 실행 결과, 사업자 유형·위험 탭, 세부 설정 패널, 수익성 분석에서 계약가 넘기기) |

- "감싸기"는 HTML 문자열로 화면을 그리는 큰 기존 코드를 템플릿으로 다시 쓰지 않고, 전역 변수 대신 `import`를 쓰는 ES 모듈로 옮겨 Vue 뷰에서 호출한 것이다. 화면 동작은 기존 코드 그대로다.
- 원가 에이전트(`/agent`)는 로컬에서 띄우지 않았다. 청구서 업로드는 오류 화면까지만 비교했다. 에이전트가 꺼져 있을 때 예전 `serve.py`는 503, Vite 개발 서버는 502를 돌려주고 화면 문구는 상태 코드로 고르기 때문에 문구 한 줄이 다르게 나온다. 같은 코드 경로이고, 배포(nginx)에서는 두 사이트가 같은 응답을 받는다.
- 배포용 빌드(nginx로 서빙)도 개발 서버와 비교해 홈·원가·카탈로그·가격 이력·장기계약·수익성 분석 화면이 0px로 같았다.

### PR 전 전체 확인 (2026-12-04, main `1e5139c` 기준)

처음 확인은 이전 세션이 시작한 시점의 사이트를 기준으로 했다. 그 뒤 main에 들어온 변경(홈 배너 "GPU 시세 인덱스", 사이드바에서 장기계약 메뉴 제거, 장기계약 시뮬레이션을 원가·제안가의 세 번째 탭으로 이동, 수익성 분석 → 장기계약 계약가 넘기기, 청구서 분석 결과의 다음 단계 안내, 세부 설정 클릭 영역 수정)을 Vue에 옮긴 뒤 아래 확인을 다시 했다.

- 예전 사이트를 크롤링해 화면 안 `#` 링크로 닿는 주소 62개(관리자·문의 제외, GPU 상세·사업자 상세·쿼리·`#cost/forecast` 포함)를 1440px에서 비교했다. 모두 0px.
- 주요 화면 16개를 390, 600, 860, 1024px에서도 비교했다. 모두 0px.
- 조작 비교: 머리글 환율 팝오버(열기, Esc, 사용자 환율 적용·복귀, 원화 환산), 에이전트 미니 패널과 질문, Copilot 질문·예시, 모바일 메뉴(열기, Esc, 이동), 사이드바 묶음 접기·이동, 가격 근거 창(열기, Esc), 홈 버튼, 키보드 Tab 순서, 화면마다 보이는 선택 상자·탭·버튼을 하나씩 바꾸기(카탈로그, GPU 상세, 사업자 상세, 사업자 비교, 가격 이력, 계약 할인, 장기계약, 홈), 수익성 분석의 계약 기간 선택과 장기계약으로 넘기기(넘긴 뒤 둘러보기·실행 포함), 원가 탭 사이 이동, 장기계약 세부 설정 패널 열기·입력. 아래 의도된 차이를 빼면 모두 0px.
- CSV 다운로드 5종(가격 이력, 사업자 비교, GPU 상세 조건 비교, 계약 할인 요금제, 장기계약 매출 차이)은 파일 내용이 같았다. 카탈로그 CSV 버튼(`#rwCatCSV`)은 두 사이트 모두에서 보이는 화면을 찾지 못해 비교하지 못했다.
- 새 사이트는 콘솔 오류가 없고 `/api/v1` 밖의 `/api/*`를 부르지 않는다. 예전 사이트는 모든 화면에서 `/api/workspace`, `/api/meta`를 불렀다.
- 이 확인에서 찾아 고친 것: 좁은 화면(860px 이하)에서 장기계약·Copilot 머리 띠 제목이 사라지던 문제(기존 띠의 빈 첫 칸이 없었다), 사용자 환율 적용 후 "사용자 가정 적용 중 · 새로고침하면 초기화" 안내가 빠졌던 문제.

### 의도된 차이

| 어디 | 예전 | Vue | 이유 |
|---|---|---|---|
| 환율 팝오버 | "금리 자료 보기" 버튼 | 없음 | `/api/erd/interest`가 BE에 없어 배포된 예전 사이트에서도 늘 조회 실패 |
| 환율 팝오버 출처 링크 | "환율 출처 보기 ↗ ↗" | "환율 출처 보기 ↗" | 예전은 화살표가 두 번 붙었다 |
| 없는 주소 (`#nope`) | 머리글 환율·메뉴 강조가 빠진 홈 | `#/home`으로 이동 | 예전 동작이 깨져 있었다 |
| 사업자 비교 › 비교 상품 | 마지막 중복 항목 | 첫 항목 | 아래 "고친 기존 버그" |

### 이전하지 않은 화면

| 화면 | 처리 |
|---|---|
| 로그인, 사용자 관리, DB 조회, QA, 문의 관리 (`#users`, `#db`, `#qa`, `#admin-inquiries`) | 버림. `#/qa`, `#/data`는 `#/trend`로, 나머지는 홈으로 넘어간다. |
| 워크스페이스 문의 `#inquiries` | 버림. `/api/inquiries*`만 쓰고 BE에 없으며, 기존 사이드바에도 메뉴가 없다. |
| 사업성 `#bizcase` | 버림. `/api/bc/*`만 쓰고 BE에 없다. 메뉴에도 없다. |
| 공개 데이터 `/public-data` | 버림. nginx가 `/#/trend`로 넘긴다. |
| 원가 입력 계산기·1GW 데이터센터 모형·리스 원가 화면 | 예전 사이트에서도 `cost-workspace.js`가 `#cost`를 청구서 분석·수익성 분석 두 탭으로 덮어써 닿지 않던 코드다. 옮기지 않았다. |

## 3. 예전 `/api/*` → `/api/v1/*`

화면 코드 기준으로 정리했다. 같은 화면이 쓰던 예전 API를 Vue 화면이 대신 부르는 API에 맞췄다.

| 예전 | 지금 | 쓰는 화면 |
|---|---|---|
| `/api/catalog`, `/api/catalog/model/*`, `/api/catalog/provider/*`, `/api/meta` | `/api/v1/catalog` | 홈, 카탈로그, 사업자 비교, 원가(모델 목록) |
| `/api/market`, `/api/market/offer/*`, `/api/prices`, `/api/compare`, `/api/pair-prices` | `/api/v1/market/offers`, `/api/v1/market/offers/{id}`, `/api/v1/market/summaries` | 홈, 카탈로그, 사업자 비교 |
| `/api/erd/observation/*` | `/api/v1/market/observations/{id}` | 가격 근거 창 |
| `/api/trend`, `/api/lifecycle`, `/api/lag` | `/api/v1/market/price-histories` | 가격 이력, 카탈로그 추이 카드 |
| `/api/discounts`, `/api/erd/contracts` | `/api/v1/market/products/{id}/contracts`, `/api/v1/contract-price-scenarios` | 계약 할인·견적 |
| `/api/fx/exim`, `/api/rates/refresh` | `/api/v1/exchange-rates/latest`, `/api/v1/exchange-rate-simulations` | 머리글 환율, 견적, 장기계약 |
| `/api/ask`, `/api/ask/examples` | `/query/v1/messages` (가격 질의 에이전트, SSE) | Pricing Copilot |
| `/api/cost`, `/api/cost/simulate` | `/agent/v1/agent/*` (원가 에이전트) | 원가·제안가 |

### 버린 예전 API

- 로그인·관리자: `/api/admin/users*`, `/api/admin/inquiries*`, `/api/db/*`, `/api/qa*`, `/api/workspace`
- 문의: `/api/inquiries`, `/api/inquiries/types`, `/api/inquiries/mine`
- 수집 운영 화면(QA와 함께 버림): `/api/erd/operations`. BE의 `/api/v1/operations/*`도 Vue 화면은 쓰지 않는다.
- 수집·보관 자료: `/api/collect`, `/api/erd/interest`, `/api/erd/status`, `/api/erd/comparison`, `/api/aggregators/gpufinder`, `/api/events`
- 공개 데이터 보관본: `/api/public-data/summary`, `/api/public-data/records`, `/api/public-data/history`, `/api/public-data/download`
- 원가 버전 저장: `/api/cost/activate`
- 사업성: `/api/bc/model`, `/api/bc/assumptions`

## 4. 고친 기존 버그

- 사업자 비교: 약정 상품의 관측 ID가 `null`이면 예전 선택 상자는 마지막 중복 `'undefined'` 항목을 골랐다. Vue는 첫 항목을 고른다.

## 5. 배포

| 경로 | 처리 |
|---|---|
| `/`, `/index.html` | Vue 앱 (`web/dist/index.html`). 해시 라우터라 화면 주소는 `/#/home` 형식 |
| `/assets/*` | Vue 빌드 산출물 (1년 캐시, 파일명 해시) |
| `/static/*` | 기존 정적 파일. Vue 앱의 이미지·글꼴(`web/public/static`)과 같은 파일이다 |
| `/legacy/` | 기존 사이트 `index-erd.html` (비교·되돌림용) |
| `/app/*` | `/`로 넘긴다 (이전 중에 쓰던 주소) |
| `/public-data` | `/#/trend`로 넘긴다 |
| `/api/v1/*`, `/agent/*`, `/query/*` | Spring BE, 원가 에이전트, 가격 질의 에이전트 프록시 (변경 없음) |
| 그 밖의 `/api/*` | 503 |

예전 주소 `/#catalog/gpu/H100` 같은 해시는 Vue 앱이 `/#/catalog/gpu/H100`으로 바꿔 연다. `#cost/manual`, `#cost/datacenter`는 수익성 분석 탭으로, `#forecast`는 장기계약 탭(`#/cost/forecast`)으로 간다.

Dockerfile은 `web/`을 빌드해 nginx 이미지에 넣고, CI(`.github/workflows/ci.yml`)의 `web` 작업이 `npm test`와 `npm run build`를 돌린다.

## 6. 코드 구조 (`web/`)

- Vue 3, vue-router 4 (해시), Vite 8.
- `src/router.js`: 화면 경로. `meta.band`는 페이지 머리 띠 제목, `meta.body`는 기존 CSS가 쓰는 body 클래스.
- `src/App.vue`: 머리글, 사이드바, 띠, 본문.
- `src/lib/`: 기존 `static/*.js|mjs` 계산 로직을 ES 모듈로 옮긴 것. `src/lib/legacy/`는 감싼 화면 모듈.
- `src/stores/`: `quote.js`(견적, 원가 결과 받기), `cost-report.js`(청구서 보고서 → 수익성 분석, 수익성 분석 → 장기계약 계약가 넘기기), `copilot.js`, `evidence.js`, `fx.js` 등.
- `tests/`: `node --test`. 기존 `tests/*.test.mjs` 가운데 Vue 앱이 쓰는 모듈의 테스트를 옮겼다. 전역 스크립트를 `vm`으로 읽던 테스트는 ES 모듈에 맞춰 다시 썼고, 이전하지 않은 화면(관리자·QA·데이터센터 모형 등)과 DOM 컴포넌트로 바뀐 부분(머리글 환율 팝오버, Copilot 미니 패널)의 테스트는 옮기지 않았다. 루트 `tests/`는 `/legacy/` 사이트용으로 그대로 둔다.

### 큰 명령형 화면을 감싸는 방법

1. IIFE 껍데기를 벗기고 `window.*` 전역 대신 `import`를 쓴다 (`Chart`는 `lib/chart.js`, `GpuFx`는 `lib/fx.js`, `GpuV02`는 `lib/v02-calculations.js`).
2. `window.XXX = { render() {...} }`를 `export function render(root)`로 바꾸고 `calculatorFrame(...)` 호출은 지운다 (띠는 라우트 `meta.band`가 맡는다).
3. `document.getElementById`·`document.querySelectorAll('#v-xxx ...')`는 `root` 안에서 찾게 바꾼다. 자기 자신(`$('v-xxx')`)을 찾던 코드는 `root`로 직접 바꾼다.
4. 화면을 떠날 때 그래프 `destroy`, document 이벤트 해제 등을 한다. 늦게 끝난 비동기 작업이 떨어져 나간 DOM에 써도 오류가 나지 않게 한다.
5. 뷰에서는 `<section id="v-xxx" ref="root" class="view">`를 두고 `onMounted`에서 그린다. 예: `views/CostView.vue`.

모듈 수준 상태(계산 결과, 진행 중인 청구서 세션 등)는 기존처럼 화면을 나갔다 와도 남는다.

## 7. 로컬 실행과 비교

```bash
cd web && npm ci && npm run dev
```

`http://127.0.0.1:5173/`. 개발 서버는 `/api/v1`을 `GPU_SPRING_BASE_URL`(기본 `127.0.0.1:18092`), `/agent`를 `GPU_COST_AGENT_URL`(`18096`), `/query`를 `GPU_QUERY_AGENT_URL`(`18097`)로 넘긴다.

예전 화면과 비교할 때:

| 무엇 | 주소 | 띄우는 법 |
|---|---|---|
| Postgres 16 | `127.0.0.1:5432`, DB `gpu_market` | 표 정의는 AI 저장소 `collector/src/gpu_collector/sql/ddl.sql`, `seed.sql`. 가격은 `python3 web/scripts/compare/synth.py /tmp/synth.sql`로 만든 합성 데이터 |
| BE (Spring, JDK 17) | `127.0.0.1:18092` | `./gradlew bootJar -x test` 후 `DATABASE_URL=jdbc:postgresql://127.0.0.1:5432/gpu_market DATABASE_USER=... DATABASE_PASSWORD=... SPRING_PROFILES_ACTIVE=local SERVER_PORT=18092 java -jar build/libs/gpu-market-backend-0.1.0-SNAPSHOT.jar` |
| 예전 화면 | `http://127.0.0.1:18091/#cost` | `python3 serve.py` |
| 새 화면 | `http://127.0.0.1:5173/#/cost` | `cd web && npx vite --host 127.0.0.1` |

비교 도구 (`web/scripts/compare/`, 결과는 `/srv/shots/`):

- `interact.cjs <이름> <예전 주소> <새 주소> <단계 JSON>`: 같은 조작을 두 화면에서 하고 전체 화면을 찍는다. 단계는 `click`, `select`, `fill`, `type`(숫자 칸), `press`, `wait`, `top`, `eval`(페이지에서 JS 실행), `reload`, `upload`(파일 넣기), `viewport`(보이는 영역만).
- `diff.py <이름>`: `diff pixels 0`이면 같다. 다르면 `diff bands`가 다른 세로 구간을 알려 준다.
- `shoot1.cjs`: 한 화면 스크린샷.

주의: 장기계약 둘러보기는 `localStorage`의 `gpuau.contractTour.v1`로 한 번만 뜬다. 그래프 y축이 1.5px 어긋나면 `lib/chart.js`를 거치지 않고 Chart.js를 직접 쓴 경우다.
