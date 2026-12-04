#!/usr/bin/env bash
# 운영 RDS(public 스키마)를 덤프해 data/gpu_erd.dump로 받는다. (내 PC에서 실행: kubeconfig·학교망 필요)
# RDS는 사설망이라 클러스터 안의 airflow-scheduler Pod에서 pg_dump를 돌린다(RDS는 읽기만).
#   ./rds-dump.sh                         기본 kubeconfig: ~/.kube/u1-3.yaml
#   KUBECONFIG=~/.kube/other.yaml ./rds-dump.sh
set -euo pipefail
cd "$(dirname "$0")"
export KUBECONFIG="${KUBECONFIG:-$HOME/.kube/u1-3.yaml}"
command -v kubectl >/dev/null || { echo "kubectl이 필요합니다"; exit 1; }
[ -f "$KUBECONFIG" ] || { echo "kubeconfig가 없습니다: $KUBECONFIG"; exit 1; }
mkdir -p data
echo "RDS 덤프 중... (몇 분 걸릴 수 있음)"
kubectl -n u1-3 exec deploy/airflow-scheduler -c scheduler -- \
  sh -c 'pg_dump "$DATABASE_URL" -n public -Fc --no-owner --no-privileges' > data/gpu_erd.dump.part
mv data/gpu_erd.dump.part data/gpu_erd.dump
ls -lh data/gpu_erd.dump
echo "다음: ./restore.sh  (로컬 DB에 적재)"
