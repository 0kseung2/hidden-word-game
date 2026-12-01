#!/usr/bin/env bash
set -euo pipefail

ROOT="/home/okys515/hidden-word-game"
HF_PYTHON="/dataset/okys515/customforcing/conda/envs/longlive_rag/bin/python"

# Ensure secrets are cleared from memory on exit/interrupt
cleanup() {
  unset HF_TOKEN VERCEL_TOKEN || true
}
trap cleanup EXIT INT TERM

echo "============================================================"
echo "  히든 워드 × 꼬맨틀 원클릭 무료 배포 (HF Spaces + Vercel)"
echo "  * 입력하신 토큰은 화면/파일/히스토리에 절대 저장되지 않습니다."
echo "============================================================"
echo ""

# 1. Secure hidden input for both tokens
read -rsp "1) Hugging Face Write Token 입력 (숨김): " HF_TOKEN
echo ""
if [ -z "$HF_TOKEN" ]; then
  echo "오류: Hugging Face 토큰이 비어 있습니다." >&2
  exit 1
fi

read -rsp "2) Vercel Token 입력 (숨김): " VERCEL_TOKEN
echo ""
if [ -z "$VERCEL_TOKEN" ]; then
  echo "오류: Vercel 토큰이 비어 있습니다." >&2
  exit 1
fi

read -rp "3) 프로젝트 이름 (기본값: hidden-word-game, 엔터로 유지): " PROJECT_NAME
PROJECT_NAME="${PROJECT_NAME:-hidden-word-game}"
SPACE_NAME="${PROJECT_NAME}-api"

echo ""
echo "▶ [1/3] 백엔드 업로드 중 (Hugging Face Docker Space: ${SPACE_NAME})..."
export HF_TOKEN
export HF_SPACE_NAME="$SPACE_NAME"

HF_OUT="$("$HF_PYTHON" "$ROOT/offline/deploy_hf.py")"
BACKEND_URL="$(echo "$HF_OUT" | grep '^BACKEND_URL=' | tail -n1 | cut -d= -f2-)"

if [ -z "$BACKEND_URL" ]; then
  echo "오류: Hugging Face Space URL을 가져오지 못했습니다." >&2
  exit 1
fi
echo "✔ 백엔드 주소 확정: $BACKEND_URL"

echo ""
echo "▶ [2/3] 프론트엔드 프로덕션 배포 중 (Vercel: ${PROJECT_NAME})..."
cd "$ROOT/frontend"
VERCEL_OUT="$(
  npx --yes vercel@latest deploy \
    --prod \
    --yes \
    --non-interactive \
    --token "$VERCEL_TOKEN" \
    --project "$PROJECT_NAME" \
    --create-if-missing \
    --build-env "NEXT_PUBLIC_API_URL=$BACKEND_URL" \
    --env "NEXT_PUBLIC_API_URL=$BACKEND_URL" 2>&1 | tee /dev/stderr
)"
FRONTEND_URL="$(echo "$VERCEL_OUT" | grep -Eo 'https://[a-zA-Z0-9._-]+\.vercel\.app' | tail -n1)"

echo "✔ 프론트엔드 배포 완료: $FRONTEND_URL"

echo ""
echo "▶ [3/3] 백엔드 Docker 빌드 완료 대기 중 (${BACKEND_URL}/api/health)..."
echo "   (최초 1회 Docker 빌드에 1~3분 걸립니다. Ctrl+C로 대기만 건너뛰어도 배포는 계속됩니다.)"

READY=0
for i in $(seq 1 36); do
  if curl -sf --max-time 5 "${BACKEND_URL}/api/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  printf "   [%02d/36] 빌드 중...\r" "$i"
  sleep 5
done
echo ""

echo "============================================================"
if [ "$READY" -eq 1 ]; then
  echo "🎉 모든 배포가 완료되고 백엔드도 정상 가동 중입니다!"
else
  echo "⏳ 프론트엔드 배포 완료! 백엔드는 Hugging Face에서 아직 빌드 중입니다."
  echo "   잠시 후 ${BACKEND_URL}/api/health 가 {\"status\":\"ok\"}로 뜨면 바로 플레이 가능합니다."
fi
echo ""
echo "📱 휴대폰 접속 주소 : $FRONTEND_URL"
echo "⚙️  백엔드 API 주소 : $BACKEND_URL"
echo "============================================================"
