---
title: Hidden Word Kkomantle API
emoji: 🔥
colorFrom: red
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---

# Hidden Word × 꼬맨틀 백엔드 API (Hugging Face Spaces)

CPU 전용 초고속 한국어 의미 유사도 엔진 (`nlpai-lab/KURE-v1` 오프라인 추출 int8 벡터 29.25MB) + 1:1 실시간 WebSocket 게임 서버입니다.

- Health Check: `GET /api/health`
- Solo API: `GET /api/solo/daily`, `POST /api/solo/random`, `POST /api/solo/guess`
- 1:1 Multiplayer: `POST /api/rooms`, `WS /ws/rooms/{code}`
