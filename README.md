# 히든 워드 × 꼬맨틀 (Korean Semantic Similarity Web Game)

《데블스 플랜: 데드 어게인》의 **히든 워드(1:1 심리전)**와 **꼬맨틀(솔로 & 1:1 서로 맞추기)**을 모두 지원하는 모바일 최적화 웹 애플리케이션입니다.

## 핵심 아키텍처 (런타임 GPU Zero / API Zero)
- **오프라인 1회 추출**: `nlpai-lab/KURE-v1`으로 한국어 일반명사 **29,955개**(출제 후보 3,000개)의 벡터를 미리 1회 추출하여 `data/embeddings.i8.bin`(29.25MB)으로 경량 패키징했습니다.
- **런타임 운영비 0원**: 실제 서버는 GPU나 외부 LLM API 없이 순수 CPU NumPy 내적 연산만으로 3만 단어 유사도와 순위를 ~6.8ms 내에 계산합니다.

## 프로젝트 구조
- `data/`: 사전 계산된 한국어 명사 사전(`vocab.json`) 및 int8 양자화 임베딩(`embeddings.i8.bin`, `scales.f32.bin`, `meta.json`)
- `offline/`: 한국어 사전 생성(`build_vocab.py`) 및 임베딩 추출(`extract_embeddings.py`) 스크립트
- `backend/`: FastAPI + WebSocket 백엔드 (`Dockerfile` 포함)
- `frontend/`: Next.js + Tailwind CSS 모바일 퍼스트 PWA 프론트엔드
- `hf-space/`: Hugging Face Spaces (Docker CPU 무료) 바로 업로드용 독립 패키지

---

## 외부 무료 배포 가이드 (추천: Hugging Face Spaces + Vercel)

### Step 1. 백엔드 배포 — Hugging Face Spaces (무료 CPU 16GB RAM, 48시간 슬립 없음)
1. [Hugging Face Spaces](https://huggingface.co/new-space)에서 새 Space 생성:
   - Space name: 예) `hidden-word-api`
   - SDK: **Docker** (Blank 템플릿)
   - Hardware: **CPU basic · 2 vCPU · 16 GB RAM · Free**
2. 이 서버의 `hf-space/` 폴더를 해당 Space에 푸시(또는 웹 UI `Files -> Add file -> Upload files`로 업로드):
   ```bash
   cd /home/okys515/hidden-word-game/hf-space
   git init
   git lfs track "*.bin"
   git add .
   git commit -m "Deploy Hidden Word API"
   git remote add origin https://huggingface.co/spaces/<HF_유저명>/hidden-word-api
   git push -u origin main
   ```
3. 빌드가 끝나면 `https://<HF_유저명>-hidden-word-api.hf.space/api/health` 접속 시 `{"status":"ok",...}` 확인!

*(대안: Render 무료 티어 사용 시 메인 레포를 GitHub에 푸시 후 Render Blueprint 연결 → `render.yaml` 자동 배포)*

### Step 2. 프론트엔드 배포 — Vercel (무료)
1. `/home/okys515/hidden-word-game` 레포를 GitHub에 푸시합니다:
   ```bash
   cd /home/okys515/hidden-word-game
   git remote add origin https://github.com/<깃허브_유저명>/hidden-word-game.git
   git push -u origin main
   ```
2. [Vercel](https://vercel.com/new)에서 해당 GitHub 레포를 Import합니다:
   - **Root Directory**: `frontend`
   - **Environment Variables**:
     - `NEXT_PUBLIC_API_URL` = `https://<HF_유저명>-hidden-word-api.hf.space`
3. Deploy 완료 후 발급된 `https://<프로젝트명>.vercel.app` 주소를 휴대폰에서 열고, 친구에게 공유해 1:1 대결을 즐기세요!

---

## 로컬 실행 방법
```bash
# 터미널 1: 백엔드 (포트 8000)
cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000

# 터미널 2: 프론트엔드 (포트 3000)
cd frontend && npm run dev
```
