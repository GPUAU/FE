#!/usr/bin/env bash
# 로컬 DB에 가격·환율을 한 번 수집해 넣는다. (start.sh로 스택을 먼저 띄운다)
#   ./collect.sh              키 없이 되는 사업자 + .env에 키가 있는 원천
#   ./collect.sh azure verda  고른 사업자만
#
# 키가 필요한 원천: aws(AWS_ACCESS_KEY_ID·AWS_SECRET_ACCESS_KEY), fx(KOREAEXIM_API_KEY), hyperstack(HYPERSTACK_API_KEY)
# 수집 하나가 실패해도 나머지는 계속한다. 결과 요약(JSON)은 사업자마다 화면에 찍힌다.
set -uo pipefail
cd "$(dirname "$0")"
[ -f .env ] || { echo ".env가 없습니다. 먼저 ./start.sh를 실행하세요"; exit 1; }

has() { grep -qE "^$1=.+" .env; }

if [ $# -gt 0 ]; then
  targets=("$@")
else
  targets=()
  has KOREAEXIM_API_KEY && targets+=(fx)   # 환율을 먼저 넣어야 EUR(Scaleway) 환산·원화 환산이 된다
  targets+=(azure verda nebius oracle scaleway)
  has AWS_ACCESS_KEY_ID && has AWS_SECRET_ACCESS_KEY && targets+=(aws)
  has HYPERSTACK_API_KEY && targets+=(hyperstack)
fi

failed=()
for t in "${targets[@]}"; do
  echo "== collect $t"
  docker compose run --rm -q collector collect "$t" || failed+=("$t")
done

if printf '%s\n' "${targets[@]}" | grep -qx fx || has KOREAEXIM_API_KEY; then
  echo "== convert krw"
  docker compose run --rm -q collector convert krw || failed+=("convert-krw")
fi

echo
if [ ${#failed[@]} -gt 0 ]; then
  echo "종료 코드가 0이 아닌 단계: ${failed[*]} (위 JSON의 status·reason 확인)"
fi
echo "확인: docker compose run --rm collector report --model H100"
