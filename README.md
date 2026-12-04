# GPUAU FE

GPU 클라우드 가격 비교 화면입니다. Vue 3 앱(`web/`) 하나로 되어 있습니다.
예전 HTML·JavaScript 사이트에서 옮긴 과정과 결과(화면별 방식, API 대응표, 버린 기능)는 `docs/VUE_MIGRATION.md`에 있습니다.

## 폴더

| 경로 | 내용 |
|---|---|
| `web/` | Vue 앱 (Vue 3, vue-router 4, Vite 8, Chart.js 4.4.1) |
| `web/src/views/` | 화면 (홈, Copilot, GPU 탐색, 사업자 비교, 가격 이력, 계약 할인, 원가·제안가) |
| `web/src/components/` | 화면 조각 (머리글 환율, 사이드바, 근거 창, 화면별 컴포넌트) |
| `web/src/lib/` | 계산·API 로직. `lib/legacy/`는 원가·제안가 탭 본문을 그리는 기존 모듈을 ES 모듈로 옮긴 것 |
| `web/src/stores/` | `reactive` 상태 저장소 (Pinia 없음) |
| `web/src/styles/` | 기존 sk-ui CSS (`legacy.css`가 전역으로 불러온다) |
| `web/public/static/` | 이미지·글꼴·아이콘 (`/static/...`) |
| `web/tests/` | `node --test` 테스트 |
| `deploy/nginx/` | 배포 nginx 설정 |
| `k8s/` | 쿠버네티스 배포 정의 |
| `ui-spec/` | 디자인·화면·접근성 명세 |
| `docs/` | Vue 이전 기록 |
| `local/` | FE·BE·AI 전체 로컬 실행 (Docker Compose) |

## 전체 로컬 실행 (FE + BE + AI)

세 저장소를 나란히 두고 `local/`에서 Docker로 한 번에 띄운다. 키는 `local/.env`에 넣는다.

```sh
cd local
./start.sh        # 또는: cp .env.example .env && docker compose up -d --build
```

화면: http://127.0.0.1:8088 — 자세한 내용(키, 가격 데이터 넣기, 개발 모드, 문제 해결)은 [`local/README.md`](local/README.md).

## 실행 (FE만)

Node 20.19 이상.

```sh
cd web
npm ci
npm run dev
```

화면: http://127.0.0.1:5173/ (예: `/#/catalog`, `/#/cost`, `/#/cost/forecast`)

개발 서버는 요청을 아래로 넘깁니다. 데이터를 보려면 BE가 떠 있어야 합니다.

| 경로 | 대상 | 바꾸는 환경 변수 (기본값) |
|---|---|---|
| `/api/v1` | Spring BE | `GPU_SPRING_BASE_URL` (`http://127.0.0.1:18092`) |
| `/agent` | 원가 에이전트 | `GPU_COST_AGENT_URL` (`http://127.0.0.1:18096`) |
| `/query` | 가격 질의 에이전트 (Copilot) | `GPU_QUERY_AGENT_URL` (`http://127.0.0.1:18097`) |

## 테스트와 빌드

```sh
cd web
npm test
npm run build
```

CI(`.github/workflows/ci.yml`)는 PR마다 같은 테스트·빌드와 Docker 이미지 빌드를 돌립니다. main에 합쳐지면 `deploy.yml`이 이미지를 올리고 배포합니다.

## 화면

| 화면 | 주소 |
|---|---|
| 홈 | `#/home` |
| Pricing Copilot | `#/agent` |
| GPU 탐색·가격 비교 | `#/catalog`, `#/catalog/gpu/H100` |
| 사업자 비교 | `#/dashboard` |
| 가격 이력 | `#/trend` |
| 계약 할인·견적 | `#/discounts` |
| 원가·제안가 › 청구서 분석 | `#/cost` |
| 원가·제안가 › 제안가 × 수익성 분석 | `#/cost/simulation` |
| 원가·제안가 › 장기계약 시뮬레이션 | `#/cost/forecast` |

예전 사이트 주소(`#catalog/gpu/H100`, `#forecast` 등)로 들어와도 새 주소로 바꿔 엽니다.

## 배포

배포 이미지는 nginx입니다(`Dockerfile`).

| 경로 | 처리 |
|---|---|
| `/`, `/assets/*`, `/static/*` | Vue 빌드 결과 (`web/dist`) |
| `/api/v1/*` | Spring BE (`BACKEND_URL`) |
| `/agent/*` | 원가 에이전트 (`AGENT_URL`) |
| `/query/*` | 가격 질의 에이전트, SSE (`QUERY_AGENT_URL`) |
| 그 밖의 `/api/*` | 503 |
| `/public-data` | `/#/trend`로 넘김 |
| `/app/*`, 그 밖의 경로 | `/`로 넘김 |

경로 규칙은 `deploy/nginx/default.conf.template`에 있습니다.
이 저장소에는 BE 소스, DB 덤프, API 키가 없습니다.
