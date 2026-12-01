#!/usr/bin/env bash
set -euo pipefail

ROOT="/home/okys515/hidden-word-game"

cleanup() {
  unset GH_TOKEN VERCEL_TOKEN || true
}
trap cleanup EXIT INT TERM

echo "============================================================"
echo "  히든 워드 × 꼬맨틀 100% 무료 배포 (GitHub + Render + Vercel)"
echo "  * 입력하신 토큰은 화면/파일/히스토리에 절대 저장되지 않습니다."
echo "============================================================"
echo ""

read -rp "프로젝트/레포 이름 (기본값: hidden-word-game, 엔터로 유지): " REPO_NAME
REPO_NAME="${REPO_NAME:-hidden-word-game}"

echo ""
echo "▶ [1/3] GitHub 레포 생성 및 코드 푸시"
read -rsp "GitHub Token 입력 (숨김 / 이미 VS Code로 푸시했으면 그냥 엔터): " GH_TOKEN
echo ""

REPO_URL=""
if [ -n "$GH_TOKEN" ]; then
  GH_USER="$(curl -sf -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" https://api.github.com/user | python3 -c "import sys, json; print(json.load(sys.stdin)['login'])")"
  if [ -z "$GH_USER" ]; then
    echo "오류: GitHub 토큰 인증에 실패했습니다." >&2
    exit 1
  fi
  echo "✔ GitHub 인증 완료: $GH_USER"

  # Create repo if it doesn't already exist (public so Render Free Blueprint works immediately)
  HTTP_CODE="$(curl -s -o /tmp/gh_create_resp.json -w "%{http_code}" \
    -X POST \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Accept: application/vnd.github+json" \
    https://api.github.com/user/repos \
    -d "{\"name\":\"${REPO_NAME}\",\"private\":false,\"description\":\"Korean Semantic Similarity Game: Hidden Word 1v1 & Kkomantle\"}")"

  if [ "$HTTP_CODE" = "201" ]; then
    echo "✔ 새 GitHub 레포 생성 완료: https://github.com/${GH_USER}/${REPO_NAME}"
  elif [ "$HTTP_CODE" = "422" ]; then
    echo "✔ 기존 GitHub 레포 사용: https://github.com/${GH_USER}/${REPO_NAME}"
  else
    echo "오류: GitHub 레포 생성 실패 (HTTP $HTTP_CODE)" >&2
    cat /tmp/gh_create_resp.json >&2
    rm -f /tmp/gh_create_resp.json
    exit 1
  fi
  rm -f /tmp/gh_create_resp.json

  REPO_URL="https://github.com/${GH_USER}/${REPO_NAME}"
  cd "$ROOT"
  # Push using one-shot extraheader so token is NEVER stored in .git/config
  AUTH_B64="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w 0)"
  git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic ${AUTH_B64}" \
    push "${REPO_URL}.git" main:main --force
  unset AUTH_B64 GH_TOKEN
  echo "✔ GitHub 코드 푸시 완료 (임베딩 29MB 포함): $REPO_URL"
else
  read -rp "이미 푸시한 GitHub 레포 주소 (예: https://github.com/아이디/hidden-word-game): " REPO_URL
  REPO_URL="${REPO_URL%.git}"
fi

echo ""
echo "============================================================"
echo "▶ [2/3] Render 무료 백엔드 배포 (카드 불필요)"
echo ""
if [ -n "$REPO_URL" ]; then
  echo "  아래 원클릭 링크를 브라우저에서 열고 [Apply] 버튼만 눌러주세요:"
  echo "  👉 https://render.com/deploy?repo=${REPO_URL}"
else
  echo "  https://dashboard.render.com -> New + -> Blueprint -> 레포 선택 -> Apply"
fi
echo ""
echo "  Render 대시보드에서 서비스가 생성되면 상단의 주소(예: https://hidden-word-api.onrender.com)를"
echo "  복사해서 아래에 붙여넣어 주세요. (빌드 중이어도 주소는 바로 복사할 수 있습니다!)"
echo "============================================================"
echo ""

read -rp "Render 백엔드 URL 붙여넣기: " BACKEND_URL
BACKEND_URL="${BACKEND_URL%/}"
if [[ ! "$BACKEND_URL" =~ ^https?:// ]]; then
  echo "오류: 올바른 URL 형식이 아닙니다 (https://... 로 시작해야 합니다)." >&2
  exit 1
fi

echo ""
echo "▶ [3/3] Vercel 프론트엔드 프로덕션 배포"
read -rsp "Vercel Token 입력 (숨김): " VERCEL_TOKEN
echo ""
if [ -z "$VERCEL_TOKEN" ]; then
  echo "오류: Vercel 토큰이 비어 있습니다." >&2
  exit 1
fi

cd "$ROOT/frontend"
VERCEL_OUT="$(
  npx --yes vercel@latest deploy \
    --prod \
    --yes \
    --non-interactive \
    --token "$VERCEL_TOKEN" \
    --project "$REPO_NAME" \
    --create-if-missing \
    --build-env "NEXT_PUBLIC_API_URL=$BACKEND_URL" \
    --env "NEXT_PUBLIC_API_URL=$BACKEND_URL" 2>&1 | tee /dev/stderr
)"
FRONTEND_URL="$(echo "$VERCEL_OUT" | grep -Eo 'https://[a-zA-Z0-9._-]+\.vercel\.app' | tail -n1)"
unset VERCEL_TOKEN

echo ""
echo "▶ 백엔드 헬스체크 확인 중 (${BACKEND_URL}/api/health)..."
READY=0
for i in $(seq 1 36); do
  if curl -sf --max-time 5 "${BACKEND_URL}/api/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  printf "   [%02d/36] Render Docker 빌드 대기 중 (Ctrl+C로 건너뛰기 가능)...\r" "$i"
  sleep 5
done
echo ""

echo "============================================================"
if [ "$READY" -eq 1 ]; then
  echo "🎉 배포 완료! 백엔드와 프론트엔드 모두 정상 작동 중입니다!"
else
  echo "⏳ 프론트엔드 배포 완료! Render 백엔드가 아직 최초 빌드 중입니다."
  echo "   잠시 후 ${BACKEND_URL}/api/health 가 {\"status\":\"ok\"}로 뜨면 바로 플레이 가능합니다."
fi
echo ""
echo "📱 휴대폰 접속 주소 : ${FRONTEND_URL:-Vercel 대시보드 확인}"
echo "⚙️  백엔드 API 주소 : $BACKEND_URL"
echo "============================================================"
