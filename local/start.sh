#!/usr/bin/env bash
# GPUAU 전체 로컬 실행: 저장소 폴더를 찾아 .env를 만들고 docker compose로 띄운다.
#   ./start.sh            빌드하고 실행
#   ./start.sh --no-build 이미지를 다시 만들지 않고 실행
set -euo pipefail
cd "$(dirname "$0")"

command -v docker >/dev/null || { echo "Docker가 필요합니다 (Docker Desktop 설치)"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "docker compose(v2)가 필요합니다"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker가 실행 중이 아닙니다. Docker Desktop을 켜 주세요"; exit 1; }

# FE/local 기준 두 단계 위(세 저장소가 나란히 있는 폴더)에서 BE·AI 폴더를 찾는다.
# git clone(BE), zip 압축 해제(BE-main), 소문자(be, be-main) 모두 찾는다.
find_repo() {
  local name="$1" lower
  lower="$(echo "$name" | tr '[:upper:]' '[:lower:]')"
  for d in "$name" "$name-main" "$lower" "$lower-main" "GPUAU-$name" "GPUAU-$name-main"; do
    if [ -d "../../$d" ]; then echo "../../$d"; return 0; fi
  done
  return 1
}

if [ ! -f .env ]; then
  cp .env.example .env
  echo ".env를 만들었습니다. 키를 넣으려면 FE/local/.env를 고친 뒤 다시 실행하세요."
fi

set_env() {  # .env의 KEY=값을 바꾼다 (sed -i는 맥·리눅스가 달라 임시 파일로)
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  awk -v k="$key" -v v="$value" -F= 'BEGIN{done=0} $1==k{print k"="v; done=1; next} {print} END{if(!done) print k"="v}' .env > "$tmp"
  mv "$tmp" .env
}

current() { grep -E "^$1=" .env | head -1 | cut -d= -f2- || true; }

for repo in BE AI; do
  key="${repo}_DIR"
  dir="$(current "$key")"
  if [ -z "$dir" ] || [ ! -d "$dir" ]; then
    if found="$(find_repo "$repo")"; then
      set_env "$key" "$found"
      dir="$found"
    else
      echo "$repo 저장소 폴더를 찾지 못했습니다. FE와 같은 폴더에 $repo(또는 $repo-main)를 두거나 .env의 $key를 고치세요."
      exit 1
    fi
  fi
  echo "$repo: $dir"
done

[ -f "$(current AI_DIR)/docker-compose.yml" ] || { echo "AI 저장소에 docker-compose.yml이 없습니다: $(current AI_DIR)"; exit 1; }
[ -f "$(current BE_DIR)/Dockerfile" ] || { echo "BE 저장소에 Dockerfile이 없습니다: $(current BE_DIR)"; exit 1; }

if [ "${1:-}" = "--no-build" ]; then
  docker compose up -d
else
  docker compose up -d --build
fi

# data/gpu_erd.dump가 있고 로컬 DB에 가격이 하나도 없으면 덤프를 자동으로 넣는다(처음 실행 때)
if [ -f data/gpu_erd.dump ]; then
  n="$(docker compose exec -T db psql -U postgres -d gpu_erd -tAc 'select count(*) from price_observation' 2>/dev/null || echo 0)"
  if [ "${n:-0}" = "0" ]; then
    echo "data/gpu_erd.dump를 로컬 DB에 적재합니다"
    ./restore.sh data/gpu_erd.dump
  fi
fi

port="$(current WEB_PORT)"; port="${port:-8088}"
echo
docker compose ps
echo
echo "화면:    http://127.0.0.1:${port}"
echo "Swagger: http://127.0.0.1:$(current BACKEND_PORT | sed 's/^$/18092/')/swagger-ui.html"
echo "데이터 넣기: ./rds-dump.sh → ./restore.sh (운영 RDS) 또는 ./collect.sh (공개 원천)"
