@echo off
chcp 65001 >nul
rem 덤프(data\gpu_erd.dump 또는 인자로 준 파일)를 로컬 DB(gpu_erd)에 넣는다. 기존 로컬 데이터는 덤프로 바뀐다
cd /d "%~dp0"
set F=%~1
if "%F%"=="" set F=data\gpu_erd.dump
if not exist "%F%" (echo 덤프 파일이 없습니다: %F% & pause & exit /b 1)
if not exist .env copy .env.example .env >nul
docker compose up -d --wait db
docker compose stop backend cost-agent query-agent frontend
docker compose exec -T db dropdb -U postgres --if-exists --force gpu_erd
docker compose exec -T db createdb -U postgres gpu_erd
echo 복원 중: %F%  ("schema public already exists" 오류 1건은 정상)
docker compose exec -T db pg_restore -U postgres -d gpu_erd --no-owner --no-privileges < "%F%"
docker compose exec -T db vacuumdb -U postgres -d gpu_erd --analyze-only -q
docker compose exec -T db psql -U postgres -d gpu_erd -tAc "select 'provider '||(select count(*) from provider)||', 가격 관측 '||(select count(*) from price_observation)||', 환율 '||(select count(*) from exchange_rate)"
docker compose up -d
echo 완료: http://127.0.0.1:8088
pause
