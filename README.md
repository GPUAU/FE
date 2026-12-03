# GPUAU FE

GPU 클라우드 가격 비교를 위한 Vue 3 앱(`web/`)입니다. Nginx는 Vite가 빌드한 Vue 앱을 루트 경로에서 제공합니다.
화면별 경로와 API 연동 구조는 `docs/VUE_MIGRATION.md`에 있습니다.

## Vue 앱 실행

Node 20.19 이상.

```sh
cd web
npm ci
npm run dev
```

화면: http://127.0.0.1:5173/ (예: `/#/cost`, `/#/cost/forecast`).
개발 서버는 `/api/v1`을 Spring(`GPU_SPRING_BASE_URL`, 기본 `http://127.0.0.1:18092`), `/agent`를 원가 에이전트(`GPU_COST_AGENT_URL`, 기본 `18096`), `/query`를 가격 질의 에이전트(`GPU_QUERY_AGENT_URL`, 기본 `18097`)로 넘깁니다.

```sh
cd web
npm test
npm run build
```

## 통합 미리보기

저장소 루트에서 `python3 serve.py`를 실행하면 빌드된 Vue 앱을 포트 18091에서 열 수 있습니다. Spring과 원가·질의 에이전트는 각각 별도 프로세스입니다. 팀 서버와 연결할 때는 `python3 preview_local.py` 또는 `./GPUAU_Start.command`를 사용합니다. 기본 포트는 18115입니다.

기존 HTML 구현과 비교하려면 `python3 serve.py --legacy`를 실행합니다.

## 검증

Vue 앱 테스트는 위의 `cd web && npm test`입니다. 아래는 기존 사이트와 몬테카를로 엔진 테스트입니다.

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s montecarlo/engine -p tests.py
python3 -m unittest discover -s montecarlo -p 'test*.py'
```

FE 테스트와 PM 엔진 검증은 각각의 명령으로 실행합니다.

## 배포 구조

배포 이미지는 nginx입니다. `/`에서 Vue 앱(`web/dist`), `/static/`에서 이미지·글꼴 등 정적 파일을 제공합니다. `/api/v1`은 Spring BE, `/agent`와 `/query`는 AI 에이전트로 프록시합니다. `/public-data`는 `/#/trend`로 넘깁니다. 경로 규칙은 `deploy/nginx/default.conf.template`과 `docs/VUE_MIGRATION.md`를 참고하세요.
