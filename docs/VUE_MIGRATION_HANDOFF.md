# Vue 이전 작업 인수인계

이 문서는 기존 바닐라 HTML/JS 사이트(`docker_erd_20261117/app/web/static/`)를 Vue 앱(`web/`)으로 옮기는 작업을 다른 사람(또는 다른 Claude 세션)이 이어받도록 정리한 것이다.
기준 시점: 2026-12-03, 브랜치 `claude/blissful-knuth-ny5snp` (FE).

## 1. 요청과 합의된 조건

사용자 요청: "모든 화면을 Vue로 옮겨 달라." 아래 조건으로 확정됐다.

| 항목 | 결정 |
|---|---|
| 예전 `/api/*` 호출 | BE 코드 기준으로 `/api/v1/*`에만 맞춘다. BE에 없는 예전 API는 쓰지 않는다. |
| 로그인·관리자 API·화면 | **전혀 필요 없음.** 이전하지 않고 버린다 (login, users, db, qa, admin-inquiries 등). |
| AI 문서 | `AI/docs/query-agent-architecture.md`가 Copilot 패널 위치를 `index-erd.html`로 적고 있다. 이것을 고친다 (아래 미완료 작업 참조). |
| 그래프 | Chart.js 유지. npm 의존성 `chart.js` `4.4.1`(정확한 버전)으로 고정. |
| 모양 | 기존 sk-ui 모양 그대로. 기존 CSS를 전역으로 가져온다 (`web/src/styles/legacy.css`). |
| 상태 관리 | Pinia는 쓰지 않는다. `web/src/stores/*.js`에 반응형 모듈 저장소(`reactive`)를 둔다. |

Git 규칙:
- FE, AI, BE 모두 브랜치 `claude/blissful-knuth-ny5snp`에서만 커밋하고 푸시한다. PR은 사용자가 요청할 때만 만든다.
- 커밋 메시지·코드에 모델 ID를 넣지 않는다.
- 커밋 메시지 끝에 넣는 줄:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_019XTZCks3BXqMVXpkdor5nj
  ```
  다른 세션이 이어받으면 마지막 줄은 그 세션의 주소로 바꾼다.
- 사용자의 이메일 등 개인정보를 외부로 보내지 않는다.

## 2. 진행 상황

### 화면별

| 화면 (해시) | 상태 | 방식 | 비교 결과 |
|---|---|---|---|
| 홈 `#/home` | 완료 | Vue 템플릿 | 0px 차이 |
| Pricing Copilot `#/agent` | 완료 | Vue 템플릿 (`components/copilot/CopilotPanel.vue`, `stores/copilot.js`) | 0px |
| GPU 탐색·가격 비교 `#/catalog/...` (목록, 모델, 사업자, GPU 상세) | 완료 | Vue 템플릿 | 0px (H100 상세 포함) |
| 사업자 비교 `#/dashboard` | 완료 | Vue 템플릿 | 0px (조작 포함) |
| 가격 이력 `#/trend` | 완료 | Vue 템플릿 | 0px (조작 포함) |
| 계약 할인·견적 `#/discounts` | 완료 | Vue 템플릿 | 0px (예시 계산, 시장 탭, 벤치마크 필터) |
| 장기계약 시뮬레이션 `#/forecast` | 완료, 이 문서와 함께 커밋 | **기존 모듈 감싸기** (`lib/legacy/contract-scenario.js`) | 0px (첫 화면, 둘러보기, 실행 후 결과, 위험 탭, 근거 창) |
| 원가·제안가 `#/cost` | **미완료** (`views/CostView.vue`는 빈 틀) | 기존 모듈 감싸기 예정 | — |
| 공개 데이터 `/public-data` | 이전하지 않음 | `#/trend`로 넘기기로 함 (nginx) | — |
| 워크스페이스 문의 `#inquiries` | 확인 필요 | 로그인과 묶인 기능이면 버린다 | — |

가격 근거 창(`components/EvidenceDialog.vue`)은 전역 컴포넌트다. 문서에서 `[data-market-offer]`, `[data-observation]` 클릭을 받아 열린다 (`stores/evidence.js` 안의 `installEvidenceClicks()`, `main.js`에서 호출).

### 커밋 (FE 브랜치 `claude/blissful-knuth-ny5snp`)

```
a29ae9c Vue 앱 틀과 홈 화면 이전
cf50d2e Pricing Copilot 화면과 페이지 머리 띠 이전
d6209ee GPU 탐색·가격 비교 화면과 가격 근거 창 이전
c8299e2 사업자 비교 화면 이전
580ca63 가격 이력 화면 이전, 그래프 글꼴 기본값 맞춤
bd0f5fc 계약 할인·견적 화면 이전
(이 문서와 함께) 장기계약 시뮬레이션 화면 이전 + 인수인계 문서
```

AI와 BE 저장소에는 아직 아무것도 커밋하지 않았다.

## 3. 구조 요약 (`web/`)

- Vue 3, vue-router 4(해시 방식), Vite 8.
- `src/router.js`: 화면별 경로. `meta.band`가 페이지 머리 띠의 제목 세 줄이고, `meta.body`는 화면별 body 클래스다.
- 예전 해시(`#catalog/...`)는 `#/catalog/...`로 바꿔 받는다.
- `src/App.vue`: 머리글, 사이드바, 띠, 본문을 그린다. 화면이 바뀔 때 기존 CSS가 쓰는 body 클래스를 붙인다.
- `public/static/`: 기존 `/static` 이미지, 아이콘, 글꼴을 복사해 둔 곳. 주소가 그대로 유지된다.
- `src/styles/legacy.css`: 기존 CSS를 `index-erd.html`과 같은 순서로 `@import`한다. 장기계약·원가 화면 CSS도 이미 들어 있다.
- `src/lib/`: 기존 `static/*.js|mjs`의 계산 로직을 ES 모듈로 옮긴 것.
  - 원가 쪽은 이미 옮겨 둔 상태: `lease-cost-model.js`, `cost-economics.js`, `bill-import.js`, `data-center-model.js`, `data-center-evidence.js`, `report-sensitivity.js`, `spring-cost.js`, `agent-progress-playback.js`.
- `src/lib/chart.js`: Chart.js를 감싼 `Chart`. 기존 `app.js` `chartBase()`의 기본값(글꼴 `--f-sans`, 크기 12, 색 `--ink-2`, 선 `--line-2`)을 넣고, Pretendard 글꼴이 로드되면 그래프를 다시 그린다. 그래프는 반드시 이 클래스로 만들어야 기존 화면과 픽셀이 맞는다.
- `src/lib/fx.js`: 환율 (`fetchLatestFx`, `appliedRate`, `krwText` 등). 기존 `GpuFx`에 해당한다.
- `src/lib/v02-calculations.js`: 기존 `GpuV02` (`irr`, `npv`, `cost`, `investment`, `calendarHours`).
- `src/stores/quote.js`: 견적 상태. 원가 화면에서 쓰도록 `acceptCost(result)`, `openFromCost(router)`, `invalidateCost`를 준비해 두었다. 원가 화면이 계산 결과를 견적으로 넘길 때 이것을 연결한다.
- `vite.config.js`: 개발 서버가 넘기는 요청.
  - `/api/v1` → Spring `127.0.0.1:18092`
  - `/agent` → 원가 에이전트 `18096`
  - `/query` → 가격 질의 에이전트 `18097`

### 큰 명령형 화면을 옮기는 방식 ("기존 모듈 감싸기")

장기계약(`montecarlo-scenario.js`, 98KB)과 원가(`cost-agent-ui.mjs`, 87KB 외) 화면은 HTML 문자열로 화면을 통째로 그리는 코드다. 이것을 템플릿으로 다시 쓰면 기간도 위험도 커서, 아래처럼 기존 코드를 ES 모듈로 감싸기로 했다. 사용자에게 보고할 때 "템플릿으로 다시 쓴 것이 아니라 감싼 것"이라고 솔직히 적는다.

1. IIFE 껍데기를 벗기고, `window.*` 전역 대신 `import`를 쓴다 (`Chart`는 `../chart.js`, `GpuFx.*`는 `../fx.js`, `GpuV02.irr`는 `../v02-calculations.js`).
2. `window.XXX = { render() {...} }`를 `export function render(root)`로 바꾼다. `calculatorFrame(...)` 호출은 지운다 (띠 제목은 라우트 `meta.band`가 맡는다).
3. `const $ = id => document.getElementById(id)`를 `ROOT.querySelector('#' + id)`로 바꾼다. `document.querySelectorAll('#v-xxx ...')`와 `$('v-xxx')`는 `ROOT`로 바꾼다. **`$('v-forecast')`처럼 자기 자신을 찾는 코드는 ROOT 안에서 찾으면 안 나오므로 `ROOT`로 직접 바꿔야 한다.** 둘러보기가 안 뜨던 원인이 이것이었다.
4. `export function unmount()`를 만들어 그래프 `destroy`, document 키 이벤트 해제, body에 붙인 클래스·요소 제거를 한다. 진행 중인 비동기 작업이 떨어져 나간 DOM에 써도 오류가 나지 않도록 `ROOT`는 비우지 않는다.
5. 뷰에서는 `<section id="v-xxx" ref="root" class="view">`를 두고 `onMounted(() => render(root.value))`, `onBeforeUnmount(unmount)`로 연결한다. 예시: `web/src/views/ForecastView.vue`.

모듈 수준 상태(계산 결과 등)는 기존 IIFE처럼 화면을 나갔다 와도 남는다. 기존 동작과 같다.

## 4. 남은 작업 (순서대로)

### 4.1 원가·제안가 화면 `#/cost` (가장 큼)

기존 파일 (`docker_erd_20261117/app/web/static/`):

| 파일 | 크기 |
|---|---|
| `cost-workspace.js` | 7.8KB |
| `cost-agent-ui.mjs` | 87KB |
| `lease-cost-ui.mjs` | 28KB |
| `data-center-ui.mjs` | 21KB |
| `bill-import.mjs` | 20KB |
| `cost-economics.mjs` | 4.7KB |
| `data-center-launcher.js` | — |
| `report-sensitivity-ui` | — |

할 일:
- 진입점은 `index-erd.html` 986~988행 근처의 `<script>`/`<link>`와 `app.js`의 `renderCost`다. 화면 마크업 일부는 `index-erd.html` 안 `#v-cost`에 정적으로 들어 있으니 (예: 821행 `원가 입력값`) 그것도 함께 옮겨야 한다.
- 위 "기존 모듈 감싸기" 방식으로 `web/src/lib/legacy/` 아래에 모듈을 만든다. 계산 쪽은 이미 `web/src/lib/`에 옮겨 둔 모듈을 import한다.
- 원가 결과를 견적으로 넘기는 부분은 `stores/quote.js`의 `acceptCost(result)`와 `openFromCost(router)`에 연결한다. 예전에는 전역 이벤트나 `location.hash`로 넘겼다.
- 원가 에이전트(`/agent/...`)는 로컬에 띄우지 않았다. 에이전트가 필요한 부분은 오류 화면까지만 같으면 된다.
- 픽셀 비교 후 커밋한다.

### 4.2 테스트 옮기기

- `FE/tests/*.test.mjs`(약 30개)는 기존 static 파일을 `require`/`import`한다. `web/src/lib/` 모듈을 보도록 경로를 고쳐 `web/tests/`로 옮긴다. 지금 `web/tests/`에는 `client.test.mjs` 하나만 있다.
- 로그인·관리자처럼 버린 기능의 테스트는 지운다.
- `cd web && npm test`와 `npm run build`가 통과해야 한다.

### 4.3 문서: `docs/VUE_MIGRATION.md` (작업 #2)

- 예전 `/api/*` → `/api/v1/*` 대응표.
- 버린 API 목록: 로그인·관리자, `/api/erd/interest`, 공개 데이터 보관본 등.
- 화면별 방식: 템플릿 vs 감싸기.
- 고친 기존 버그. 사업자 비교에서 약정 상품의 관측 ID가 null이면, 예전 선택 상자는 마지막 중복 `'undefined'` 항목을 골랐다. Vue는 첫 항목을 고른다.

### 4.4 AI 문서 + 배포 전환 (작업 #5)

- `AI/docs/query-agent-architecture.md` 392행 근처: Copilot 패널 위치를 `index-erd.html`에서 `web/src/components/copilot/CopilotPanel.vue`(상태는 `web/src/stores/copilot.js`, 미니 패널은 `AgentLauncher.vue`)로 고친다. AI 저장소의 같은 브랜치에 커밋하고 푸시한다.
- nginx `/`가 Vue `web/dist`를 서빙하도록 바꾼다. 기존 사이트는 원하면 `/legacy/`에 남긴다.
- `/public-data`는 `/#/trend`로 넘긴다.
- Dockerfile과 CI(`.github/workflows`)에 `web` 빌드를 넣는다.
- README를 갱신한다.

### 4.5 최종 보고 (사용자에게)

- 검증은 **합성 로컬 데이터**로 했다. 실제 운영 데이터가 아니다.
- 완료된 것, 버린 것, 감싼 화면과 템플릿 화면을 나눠 적는다.
- 고친 기존 버그를 적는다.

## 5. 로컬 검증 환경

예전 화면과 새 화면을 같은 데이터로 띄워 Playwright 스크린샷 픽셀을 비교한다. 컨테이너가 새로 뜨면 아래를 다시 만들어야 한다.

| 무엇 | 주소 | 띄우는 법 |
|---|---|---|
| Postgres 16 | `127.0.0.1:5432`, DB `gpu_market`, 사용자 `postgres` | 아래 참고 |
| BE (Spring) | `127.0.0.1:18092` | `cd BE && ./gradlew bootJar -x test`, 그다음 `SPRING_PROFILES_ACTIVE=local SERVER_PORT=18092 java -jar build/libs/gpu-market-backend-0.1.0-SNAPSHOT.jar` |
| 예전 화면 | `http://127.0.0.1:18091/#forecast` | `cd FE && python3 serve.py` (`/api/v1`은 Spring으로 넘긴다) |
| 새 화면 | `http://127.0.0.1:5173/#/forecast` | `cd FE/web && npm install && npx vite --host 127.0.0.1` |

Postgres 데이터 만들기:
1. 표 정의는 `AI/collector/src/gpu_collector/sql/ddl.sql`과 `seed.sql`.
2. 가격 데이터는 합성으로 만든다. 실제 가격이 아니다.
   ```bash
   python3 web/scripts/compare/synth.py /tmp/synth.sql
   ```
   ```bash
   psql -h 127.0.0.1 -U postgres -d gpu_market -v ON_ERROR_STOP=1 -f /tmp/synth.sql
   ```
3. 접속 설정은 `BE/src/main/resources/application-local.yml`을 따른다.

비교 도구 (`web/scripts/compare/`). 결과 경로는 `/srv/shots/`로 박혀 있으니 필요하면 고친다.
- `interact.cjs`: 같은 조작을 예전/새 화면에서 하고 전체 화면을 찍는다.
  - 단계 종류: `click`, `select`, `fill`, `press`, `wait`, `top`(포커스 해제 후 맨 위로), `type`, `viewport`(마지막 단계면 보이는 영역만 찍음).
  - 숫자 입력칸에는 `fill` 대신 `type`을 쓴다.
  ```bash
  node interact.cjs forecast-run 'http://127.0.0.1:18091/#forecast' 'http://127.0.0.1:5173/#/forecast' '[["click","[data-t=skip]"],["click","#mfsRun"],["wait","",6000],["top"]]'
  ```
  ```bash
  python3 diff.py forecast-run
  ```
  결과가 `diff pixels 0`이면 같다. 차이가 있으면 `diff bands`가 다른 세로 구간을 보여 준다.
- `shoot1.cjs`: 한 화면 스크린샷.

비교할 때 주의:
- 장기계약 둘러보기는 `localStorage`의 `gpuau.contractTour.v1`로 한 번만 뜬다. 새 브라우저 컨텍스트에서는 매번 뜬다.
- 그래프 y축이 1.5px 어긋나면 `lib/chart.js`를 거치지 않고 Chart.js를 직접 쓴 경우다.
