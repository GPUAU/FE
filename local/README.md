# 전체 로컬 실행 (FE + BE + AI)

세 저장소를 내 PC에서 한 번에 띄워 화면까지 확인하는 방법이다.
Docker로 띄우는 방법(권장)과, 코드를 고치면서 각 서비스를 직접 띄우는 방법(개발 모드)이 있다.

```
브라우저 ─ http://127.0.0.1:8088
   │  frontend (nginx, FE/Dockerfile)
   ├─ /api/v1/* → backend      (Spring, BE)          127.0.0.1:18092
   ├─ /agent/*  → cost-agent   (FastAPI, AI)         127.0.0.1:18096
   └─ /query/*  → query-agent  (FastAPI+SSE, AI)     127.0.0.1:18097
                     │
                  db (PostgreSQL 18 + pgvector, AI/docker-compose.yml)  127.0.0.1:5435 / gpu_erd
```

| 컨테이너 | 하는 일 |
| --- | --- |
| `db` | 로컬 DB. AI 저장소의 `docker-compose.yml`을 그대로 쓴다 |
| `schema` (1회) | ERD 스키마·기준 정보 적용 (`gpu_collector.erd init`). 여러 번 돌려도 된다 |
| `query-agent-setup` (1회) | query-agent용 조회 뷰(`agent` 스키마)와 템플릿 테이블 |
| `backend` | Spring BE, `local` 프로필 (Swagger: http://127.0.0.1:18092/swagger-ui.html) |
| `cost-agent` | 원가 에이전트. 키가 없으면 규칙 매퍼로 동작 |
| `query-agent` | 가격 질의 챗봇(Copilot). 키가 없으면 뜨기는 하고 질문에 "AI 서버에 연결하지 못했어요"로 답한다 |
| `frontend` | 배포와 같은 nginx 이미지 |
| `collector` (필요할 때) | 가격 수집기. `./collect.sh` 또는 `docker compose run --rm collector ...` |

## 1. 준비

- Docker Desktop (Compose v2 포함). 메모리 4GB 이상 권장
- 세 저장소를 **같은 폴더 아래 나란히** 둔다.

```
작업폴더/
├── FE/      (또는 FE-main)
├── BE/      (또는 BE-main)
└── AI/      (또는 AI-main)
```

GitHub에서 **Code → Download ZIP**으로 받으면 폴더 이름이 `FE-main`처럼 된다. 그대로 둬도 `start.sh`가 찾는다.
직접 `docker compose`를 쓸 때는 `.env`에 `BE_DIR`·`AI_DIR`을 추가한다(예: `BE_DIR=../../BE-main`).

## 2. 실행

맥·리눅스(윈도우는 Git Bash·WSL에서도 된다):

```bash
cd FE/local
./start.sh
```

윈도우 PowerShell 등 스크립트 없이:

```bash
cd FE/local
cp .env.example .env
docker compose up -d --build
```

처음 빌드는 10분 안팎 걸린다(Gradle·pip·npm 의존성, OCR 모델). 끝나면 http://127.0.0.1:8088 을 연다.

- 상태: `docker compose ps` (`schema`·`query-agent-setup`은 `Exited (0)`이 정상)
- 로그: `docker compose logs -f backend` (서비스 이름: `backend`, `cost-agent`, `query-agent`, `frontend`, `db`)
- 중지: `docker compose down` / DB까지 지우기: `docker compose down -v`
- 코드를 고친 뒤 다시 반영: `docker compose up -d --build <서비스>`

## 3. 키 넣기

`FE/local/.env`에 넣고 `docker compose up -d`를 다시 실행한다(바뀐 서비스만 다시 뜬다). `.env`는 Git에 올라가지 않는다.

| 변수 | 쓰는 곳 | 없으면 |
| --- | --- | --- |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | cost-agent(LLM 매퍼·판단자), query-agent(Copilot) | cost-agent는 규칙 매퍼, Copilot은 오류 문구로 답함 |
| `KOREAEXIM_API_KEY` | 수집기 `collect fx` (화면 USD/KRW 환율) | 직접 수집 시 환율 "미확보" (RDS 덤프를 쓰면 덤프의 환율 사용) |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD` | backend, 두 에이전트, 수집기, 스키마 준비 | 기본값: 로컬 DB 컨테이너 `db:5432/gpu_erd`, `postgres`/`postgres` |

- DB 기본값은 이 스택의 `db` 컨테이너다. 로컬 실행이면 그대로 둔다. `db` 컨테이너의 계정은 `AI/docker-compose.yml`이 `postgres`/`postgres`로 만든다.
- 다른 PostgreSQL을 쓰면 실행할 때 그 DB에 스키마(seed)·조회 뷰·템플릿 테이블을 만든다. **운영 RDS를 넣지 않는다**(4절 덤프로 옮긴다). 비밀번호에 `@ : / #` 같은 문자가 있으면 URL 인코딩한다.
- `restore.sh`와 자동 적재는 `db` 컨테이너에만 넣는다.
- 그 밖에 compose가 받는 선택 값(필요할 때만 `.env`에 추가): `EMBEDDING_MODEL`(Copilot 템플릿 검색, 없으면 그 기능만 꺼짐), `ROUTER_MODEL`·`REVIEW_MODEL`(없으면 `OPENAI_MODEL`), `OPENAI_BASE_URL`, `LANGSMITH_API_KEY`·`LANGSMITH_TRACING`, 수집기 `AWS_ACCESS_KEY_ID`·`AWS_SECRET_ACCESS_KEY`·`HYPERSTACK_API_KEY`, 포트 `WEB_PORT`(8088)·`BACKEND_PORT`(18092)·`COST_AGENT_PORT`(18096)·`QUERY_AGENT_PORT`(18097), 저장소 경로 `BE_DIR`·`AI_DIR`(`start.sh`가 자동으로 채움).

## 4. 가격 데이터 넣기

새 DB에는 사업자·모델 같은 기준 정보만 있고 가격이 없다(화면에 0개·미확보로 보인다).

### 운영 RDS 데이터 옮기기 (권장)

```bash
./rds-dump.sh      # RDS public 스키마 → data/gpu_erd.dump (kubectl, ~/.kube/u1-3.yaml, 학교망 필요. RDS는 읽기만)
./restore.sh       # data/gpu_erd.dump → 로컬 gpu_erd (기존 로컬 데이터 교체, 조회 뷰 재생성, 앱 재기동)
```

윈도우는 `rds-dump.bat`, `restore.bat`(PowerShell `>`는 덤프를 깨뜨린다). `data/gpu_erd.dump`가 있으면 `start.sh`가 처음 실행할 때(가격 0건) 자동으로 적재한다. 덤프는 Git에 올리지 않는다.

### 공개 원천에서 직접 수집

```bash
./collect.sh                 # 키 없이 되는 azure·verda·nebius·oracle·scaleway + .env에 키가 있는 fx·aws·hyperstack
./collect.sh azure oracle    # 고른 사업자만
docker compose run --rm collector report --model H100   # 적재 확인
```

과거 이력은 `docker compose run --rm collector backfill azure --since 2025-10`처럼 넣는다(명령은 `AI/collector/README.md`).
운영 RDS 덤프를 쓰려면 `AI/query-agent/README.md` "로컬 테스트 DB"를 따른다. 덤프를 `gpu_erd`에 복원하면 이 스택이 그대로 읽는다.

## 5. 개발 모드 (서비스를 직접 띄우기)

코드를 고치며 바로 확인할 때. DB만 Docker로 띄우고 나머지는 각자 실행한다. 포트는 FE 개발 서버 기본값에 맞췄다.

필요한 것: JDK 17 이상(17이 없으면 Gradle이 받아 온다), Node 20.19 이상, Python 3.12, [uv](https://docs.astral.sh/uv/)

```bash
# 1) DB + 스키마 (AI 폴더)
cd AI
docker compose up -d
cd collector && uv venv && uv pip install -e '.[dev]'
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5435/gpu_erd .venv/bin/python -m gpu_collector.erd init
```

```bash
# 2) BE (BE 폴더) → 127.0.0.1:18092
export DATABASE_URL=jdbc:postgresql://127.0.0.1:5435/gpu_erd DATABASE_USER=postgres DATABASE_PASSWORD=postgres
SERVER_PORT=18092 ./gradlew bootRun
```

```bash
# 3) cost-agent (AI/cost-agent) → 127.0.0.1:18096
uv venv && uv pip install -e '.[dev]'
cp .env.example .env    # SPRING_URL=http://127.0.0.1:18092 로 바꾸고 키 입력
.venv/bin/uvicorn app.main:create_app --factory --reload --port 18096
```

```bash
# 4) query-agent (AI/query-agent) → 127.0.0.1:18097
uv sync --extra dev
cp .env.example .env    # OPENAI_API_KEY 입력, QUERY_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5435/gpu_erd
uv run python -m app.template_admin views && uv run python -m app.template_admin init
uv run uvicorn app.main:create_app --factory --port 18097
```

```bash
# 5) FE (FE/web) → http://127.0.0.1:5173
npm ci && npm run dev
```

Docker 스택과 개발 모드는 같은 포트·같은 DB 컨테이너 이름(`gpuau-ai-db`)을 쓰므로 동시에 띄우지 않는다(한쪽을 `docker compose down` 한 뒤 전환).
DB 데이터(볼륨)는 Compose 프로젝트별로 따로라, 한쪽에 넣은 가격 데이터는 다른 쪽에서 보이지 않는다.
개발 모드에서도 Docker 스택의 DB를 쓰고 싶으면 `FE/local`에서 `docker compose up -d db schema query-agent-setup`만 띄우면 된다.

## 문제 해결

| 증상 | 해결 |
| --- | --- |
| `container name "/gpuau-ai-db" is already in use` | AI 폴더에서 띄운 DB가 떠 있다. `cd AI && docker compose down` 후 다시 실행 |
| `port is already allocated` (5435·8088·1809x) | 그 포트를 쓰는 프로그램을 끄거나 `.env`의 `*_PORT`를 바꾼다(DB 5435는 `AI/docker-compose.yml`) |
| `include ... no such file` | `.env`의 `AI_DIR`가 틀렸다. `./start.sh`를 쓰거나 경로를 맞춘다 |
| 화면은 뜨는데 가격이 0개 | 정상(빈 DB). 4절로 수집한다 |
| 환율 "미확보" | `KOREAEXIM_API_KEY`를 넣고 `./collect.sh fx` (비영업일·11시 전에는 직전 영업일 값) |
| Copilot이 "AI 서버에 연결하지 못했어요" | `OPENAI_API_KEY`가 없거나 틀렸다. 넣고 `docker compose up -d` |
| BE 빌드 `Cannot find a Java installation ... 17` (개발 모드) | Gradle이 JDK 17을 받아 오도록 설정돼 있다. 사내망 등으로 막히면 JDK 17을 설치한다 |
| 애플 실리콘(M1~)에서 빌드가 느림 | 정상. 첫 빌드 뒤에는 캐시를 쓴다 |
