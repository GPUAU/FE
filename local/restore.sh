#!/usr/bin/env bash
# 덤프 파일(pg_dump -Fc)을 로컬 DB(gpu_erd)에 넣는다. 기존 로컬 데이터는 지우고 덤프로 바꾼다.
#   ./restore.sh                     data/gpu_erd.dump
#   ./restore.sh ~/Desktop/x.dump    다른 덤프 파일
set -euo pipefail
cd "$(dirname "$0")"
f="${1:-data/gpu_erd.dump}"
[ -f "$f" ] || { echo "덤프 파일이 없습니다: $f  (./rds-dump.sh로 받거나 경로를 지정)"; exit 1; }
[ -f .env ] || cp .env.example .env

psql_db() { docker compose exec -T db psql -U postgres -d gpu_erd -tAc "$1"; }

echo "1) DB 기동"
docker compose up -d --wait db
echo "2) 앱 중지(접속 끊기)"
docker compose stop backend cost-agent query-agent frontend >/dev/null 2>&1 || true
echo "3) gpu_erd 다시 만들기"
docker compose exec -T db dropdb -U postgres --if-exists --force gpu_erd
docker compose exec -T db createdb -U postgres gpu_erd
echo "4) 복원: $f"
# 'schema "public" already exists' 오류 1건은 정상이라 종료 코드로 판단하지 않고 아래에서 결과를 확인한다
docker compose exec -T db pg_restore -U postgres -d gpu_erd --no-owner --no-privileges < "$f" 2>&1 \
  | grep -vE 'schema "public" already exists|errors ignored on restore: 1$' | grep -E "error|ERROR" || true
providers="$(psql_db "select count(*) from provider" 2>/dev/null || echo 0)"
[ "${providers:-0}" -gt 0 ] || { echo "복원 실패: provider 테이블이 비었거나 없습니다. 덤프 파일을 확인하세요"; exit 1; }
echo "   provider $providers건, 가격 관측 $(psql_db 'select count(*) from price_observation')건, 환율 $(psql_db 'select count(*) from exchange_rate')건"
docker compose exec -T db vacuumdb -U postgres -d gpu_erd --analyze-only -q  # 통계(첫 조회가 느리지 않게)
echo "5) 스키마 보정·조회 뷰 다시 만들기, 앱 기동"
docker compose up -d
port="$(grep -E '^WEB_PORT=' .env | cut -d= -f2 || true)"; echo "완료: http://127.0.0.1:${port:-8088}"
