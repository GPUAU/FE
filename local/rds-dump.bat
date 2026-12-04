@echo off
chcp 65001 >nul
rem 운영 RDS(public 스키마)를 data\gpu_erd.dump로 받는다. kubectl·kubeconfig·학교망 필요
rem PowerShell의 > 는 바이너리를 깨뜨리므로 이 파일(cmd)로 실행한다
cd /d "%~dp0"
if "%KUBECONFIG%"=="" set KUBECONFIG=%USERPROFILE%\.kube\u1-3.yaml
if not exist "%KUBECONFIG%" (echo kubeconfig가 없습니다: %KUBECONFIG% & pause & exit /b 1)
if not exist data mkdir data
echo RDS 덤프 중... (몇 분 걸릴 수 있음)
kubectl -n u1-3 exec deploy/airflow-scheduler -c scheduler -- sh -c "pg_dump \"$DATABASE_URL\" -n public -Fc --no-owner --no-privileges" > data\gpu_erd.dump.part
if errorlevel 1 (echo 덤프 실패 & del data\gpu_erd.dump.part & pause & exit /b 1)
move /y data\gpu_erd.dump.part data\gpu_erd.dump >nul
dir data\gpu_erd.dump
echo 다음: restore.bat
pause
