# GPUAU FE — GPU 가격 비교·원가 검토 화면

GPUAU 서비스의 웹 화면입니다. GPU 시장 가격 대시보드, 조건별 가격 비교, 원가·제안가 검토,
장기계약 시뮬레이션, 가격 질의 에이전트(Pricing Copilot) 화면을 제공합니다.

> 서비스 전체 개요·아키텍처·팀 구성은 [GPUAU 조직 README](https://github.com/GPUAU)를 참고하세요.

## 기술 스택

| 구분 | 내용 |
| --- | --- |
| 화면 | **Vue 3 + Vite**(`web/`, `/app/` 경로). 기존 화면은 HTML·JavaScript(ES 모듈)·Chart.js로 만들었고 Vue로 옮기는 중 |
| 서빙 | nginx(배포), Python 표준 라이브러리 `serve.py`(로컬) |
| 테스트 | `node --test`, Python `unittest` |
| 배포 | Docker(node 빌드 → nginx-unprivileged) → AWS ECR → EKS(`u1-3`) |

### Vue 이전 현황

`web/`의 Vue 앱에는 아직 연결 확인 화면(`MigrationStatus.vue`)만 있습니다. 실제 화면은
`docker_erd_20261117/app/web/static/`의 기존 사이트에서 동작하며, 화면을 하나씩 `web/src/views/`로
옮기고 있습니다. 두 사이트는 같은 nginx에서 함께 서비스됩니다(`/` 기존 사이트, `/app/` Vue 앱).
이전 계획은 [`docs/VUE_MIGRATION.md`](docs/VUE_MIGRATION.md)에 있습니다.

## 주요 화면

| 경로 | 화면 | 연동 API |
| --- | --- | --- |
| `#home` | 워크스페이스 홈, 주요 메뉴 안내 | BE 카탈로그·시장 데이터 |
| `#dashboard` | 가격 대시보드·사업자 비교 (리전별 시장 요약과 오퍼) | BE `/api/v1/market/offers`, `/summaries` |
| `#catalog` | GPU 탐색·조건별 가격 비교 | BE `/api/v1/catalog`, `/api/v1/market/offers` |
| `#discounts` | 상품별 온디맨드·스팟·약정 할인율 | BE `/api/v1/market/products/{id}/contracts` |
| `#trend` | 가격 이력, 가격·상태 변화, 관측 원문 | BE `/api/v1/market/price-histories`, `/changes`, `/observations/{id}` |
| `#cost` | 원가·제안가 계산, 청구서 업로드 → 원가 검토 에이전트, 민감도·히트맵 | BE `/api/v1/cost-simulations`, cost-agent `/agent/*` |
| `#bizcase` | 현금흐름·IRR·목표 판매가 | BE `/api/v1/irr-simulations` |
| `#forecast` | 장기계약 시뮬레이션 (몬테카를로 12개월 가격 범위) | 브라우저 Web Worker 계산(목데이터) |
| `#agent` | Pricing Copilot: 자연어 가격 질의, 결과 표·차트, 출처 | query-agent `/query/v1/messages`(SSE) |
| `#inquiries` | 워크스페이스 문의 | — |
| `/app/` | Vue 앱 (이전 진행 중) | BE `/api/v1/catalog` |

화면별 요구사항·와이어프레임·디자인 시스템은 [`ui-spec/`](ui-spec/)에 있습니다.

## 디렉터리 구조

```text
FE/
├── web/                                  # ★ Vue 3 + Vite 앱 (/app/)
│   ├── src/
│   │   ├── main.js · App.vue · router.js # 진입점, 레이아웃, 해시 라우팅
│   │   ├── api/client.js                 # Spring 공통 응답({isSuccess, result}) 처리
│   │   └── views/                        # 화면 컴포넌트 (MigrationStatus.vue부터 이전 중)
│   ├── tests/                            # node --test
│   ├── vite.config.js                    # base /app/, 개발 서버 /api/v1 → Spring 프록시
│   └── package.json
├── docker_erd_20261117/app/web/static/   # 기존 사이트 (HTML·JS·CSS, 빌드 없음)
│   ├── index-erd.html                    # 메인 페이지 (/)
│   ├── app.js · portal-v3.js · unified-nav.js   # 라우팅·공통 레이아웃
│   ├── spring-*.mjs / spring-*.js        # BE API 클라이언트·어댑터
│   ├── market-*.js · comparison-*.js · gpu-explorer.js   # 가격 비교·대시보드
│   ├── cost-*.mjs · bill-import.mjs · cost-agent-ui.mjs  # 원가 검토·청구서 업로드
│   ├── montecarlo-*.mjs · montecarlo.js  # 장기계약 시뮬레이션 (Web Worker)
│   ├── query-agent-client.js · query-result-chart.js · spring-copilot.js  # Pricing Copilot
│   ├── fx-*.js                           # 환율 표시
│   └── fonts/ · icons/ · img/ · vendor/  # 정적 자산 (Pretendard, Chart.js 등)
├── tests/                                # 기존 사이트 단위 테스트 (node --test)
├── montecarlo/                           # 이전 PM 몬테카를로 Python 프로토타입·엔진 (참고·회귀 검증용)
├── deploy/nginx/default.conf.template    # 배포용 nginx 경로 규칙
├── k8s/frontend.yaml                     # Deployment·Service·Ingress
├── Dockerfile                            # web/ 빌드 → nginx 이미지
├── serve.py                              # 로컬 서버 (기존 사이트 + API 프록시)
├── preview_local.py                      # 배포 서버를 백엔드로 쓰는 로컬 미리보기
├── scripts/                              # 몬테카를로 목데이터 생성
├── ui-spec/                              # 제품·화면·컴포넌트·접근성 명세
├── docs/                                 # 검토 기록, Vue 이전 계획, 기능별 설계 메모
└── .github/workflows/                    # ci.yml(PR 검사), deploy.yml(main → EKS)
```

## 실행 방법

### 준비

- Node.js 20.19 이상 (CI는 22)
- Python 3.10 이상
- 연동할 서버: [BE](https://github.com/GPUAU/BE)(Spring), 필요하면 [AI](https://github.com/GPUAU/AI)의 cost-agent

### 1. Vue 앱 (개발 서버)

```bash
cd web
npm ci
GPU_SPRING_BASE_URL=http://127.0.0.1:8080 npm run dev
```

- 화면: http://127.0.0.1:5173/app/
- `/api/v1` 요청은 `GPU_SPRING_BASE_URL`(기본 `http://127.0.0.1:18092`)로 프록시합니다.
- 빌드: `npm run build` → `web/dist/`

### 2. 기존 사이트 (로컬 서버)

```bash
GPU_SPRING_BASE_URL=http://127.0.0.1:8080 GPU_LEGACY_BASE_URL='' python3 serve.py
```

- 화면: http://127.0.0.1:18091/
- 청구서 분석(원가 검토 에이전트)까지 쓰려면 `GPU_COST_AGENT_BASE_URL=http://127.0.0.1:8000`을 함께 지정합니다.
- 로컬 `serve.py`는 query-agent(`/query/`)를 프록시하지 않습니다. Pricing Copilot은 배포 환경이나 `preview_local.py`로 확인합니다.

| 환경 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `GPU_SPRING_BASE_URL` | `http://127.0.0.1:18092` | BE(Spring) 주소 |
| `GPU_COST_AGENT_BASE_URL` | (비어 있음) | cost-agent 주소. 비우면 청구서 분석 비활성 |
| `GPU_LEGACY_BASE_URL` | `http://127.0.0.1:18093` | 보관 화면용 호환 서버. `''`이면 연결 안 함 |
| `GPU_FE_PORT` | `18091` | FE 포트 |
| `GPU_FE_HOST` | `127.0.0.1` | FE 바인딩 주소 |

### 3. 배포 서버를 백엔드로 쓰는 미리보기

```bash
python3 preview_local.py
```

화면 http://127.0.0.1:18115/ 에서 로컬 화면 코드로 배포된 API(`GPU_PREVIEW_BACKEND`)를 호출합니다.
macOS에서는 `GPUAU_Start.command`를 더블클릭해도 됩니다.

### 4. Docker 이미지

```bash
docker build -t gpuau-fe .
docker run --rm -p 8080:8080 \
  -e BACKEND_URL=http://host.docker.internal:8080 \
  -e AGENT_URL=http://host.docker.internal:8000 \
  -e QUERY_AGENT_URL=http://host.docker.internal:8001 \
  gpuau-fe
```

nginx 경로 규칙: `/` 기존 사이트, `/app/` Vue 앱, `/api/v1/*` → BE, `/agent/*` → cost-agent, `/query/*` → query-agent(SSE).

## 테스트

```bash
cd web && npm test                                    # Vue 앱
node --test tests/*.test.mjs                          # 기존 사이트
python3 -m unittest discover -s montecarlo/engine -p tests.py
python3 -m unittest discover -s montecarlo -p 'test*.py'
```

## 배포

| 워크플로 | 시점 | 내용 |
| --- | --- | --- |
| `ci.yml` | `main` 대상 PR | JS 문법 검사, 테스트, Vue 빌드, Docker 빌드(푸시 없음) |
| `deploy.yml` | `main` push | 이미지 빌드 → ECR `teams/u1-3/app` → `k8s/frontend.yaml` 적용 → rollout 확인 |

## 참고 문서

- [`docs/VUE_MIGRATION.md`](docs/VUE_MIGRATION.md): Vue 점진 이전 계획
- [`ui-spec/`](ui-spec/): 제품·레이아웃·컴포넌트·접근성 명세, QA 체크리스트
- [`montecarlo/README.md`](montecarlo/README.md), [`docs/MONTECARLO_PRESENTATION.md`](docs/MONTECARLO_PRESENTATION.md): 장기계약 시뮬레이션
- [`README_연동.md`](README_연동.md), [`배포_안내.md`](배포_안내.md), [`LOCAL_REVIEW.md`](LOCAL_REVIEW.md), [`UI_UX_검토_및_적용현황.md`](UI_UX_검토_및_적용현황.md): 연동·배포·검토 기록 (작성 당시 기준)

이 저장소에는 Spring 소스·DB 덤프·API 키를 넣지 않습니다.
