"""
FastAPI backend for Korean Semantic Similarity Games:
  - Solo Mode (Kkomantle: Daily / Infinite Random / Custom Link Challenge)
  - 1v1 Multiplayer Mode (Devil's Plan Hidden Word / 1v1 Versus Race)
CPU-only, zero GPU / zero external API calls at runtime.
"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .rooms import RoomManager
from .similarity import SimilarityEngine

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[2] / "data"
DATA_DIR = Path(os.environ.get("GAME_DATA_DIR", str(DEFAULT_DATA_DIR)))

engine: SimilarityEngine | None = None
room_manager: RoomManager | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global engine, room_manager
    engine = SimilarityEngine(DATA_DIR)
    room_manager = RoomManager(engine)
    yield


app = FastAPI(
    title="히든 워드 & 꼬맨틀 API",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = os.environ.get("CORS_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in cors_origins],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_engine() -> SimilarityEngine:
    assert engine is not None, "SimilarityEngine not initialized"
    return engine


def get_rooms() -> RoomManager:
    assert room_manager is not None, "RoomManager not initialized"
    return room_manager


# =============================================================================
# Health & Vocabulary
# =============================================================================


@app.get("/api/health")
def health() -> dict[str, Any]:
    eng = get_engine()
    return {
        "status": "ok",
        "vocab_size": len(eng.words),
        "answer_candidates": len(eng.answer_words),
        "model": eng.meta.get("model_id"),
        "active_rooms": len(get_rooms().rooms),
    }


@app.get("/api/words/check")
def check_word(word: str = Query(..., min_length=1, max_length=20)) -> dict[str, Any]:
    eng = get_engine()
    w = eng.normalize_input(word)
    return {"word": w, "valid": eng.has_word(w)}


# =============================================================================
# Solo Mode (Kkomantle: Daily / Random / Custom Link) — Stateless via HMAC token
# =============================================================================


class SoloGuessRequest(BaseModel):
    puzzle_token: str = Field(..., min_length=4)
    word: str = Field(..., min_length=1, max_length=20)


class SoloHintRequest(BaseModel):
    puzzle_token: str = Field(..., min_length=4)
    best_rank: int | None = None
    guessed_words: list[str] = Field(default_factory=list)


class SoloGiveUpRequest(BaseModel):
    puzzle_token: str = Field(..., min_length=4)


class CustomCreateRequest(BaseModel):
    word: str = Field(..., min_length=1, max_length=20)
    creator: str = Field(default="", max_length=16)


@app.get("/api/solo/daily")
def solo_daily(date: str | None = None) -> dict[str, Any]:
    eng = get_engine()
    try:
        info = eng.get_daily_info(date)
    except ValueError:
        raise HTTPException(status_code=400, detail="날짜 형식이 올바르지 않습니다 (YYYY-MM-DD).")
    token = eng.encode_custom_token(info["target_word"], creator="daily")
    return {
        "mode": "daily",
        "date": info["date"],
        "puzzle_number": info["puzzle_number"],
        "puzzle_token": token,
        "top1_score": info["top1_score"],
        "top10_score": info["top10_score"],
        "top1000_score": info["top1000_score"],
    }


@app.post("/api/solo/random")
def solo_random() -> dict[str, Any]:
    eng = get_engine()
    word = eng.get_random_answer()
    token = eng.encode_custom_token(word, creator="random")
    t_id = eng.word_to_id[word]
    dist = eng._get_target_dist(t_id)
    return {
        "mode": "random",
        "puzzle_token": token,
        "top1_score": eng.calibrate_score(dist.top1, 1, dist),
        "top1000_score": eng.calibrate_score(dist.top1000, 1000, dist),
    }


@app.post("/api/solo/custom")
def solo_create_custom(req: CustomCreateRequest) -> dict[str, Any]:
    eng = get_engine()
    try:
        token = eng.encode_custom_token(req.word, creator=req.creator)
    except KeyError as e:
        raise HTTPException(status_code=400, detail=str(e).strip("'"))
    return {"puzzle_token": token, "creator": req.creator[:16]}


@app.get("/api/solo/custom/{token}")
def solo_load_custom(token: str) -> dict[str, Any]:
    eng = get_engine()
    try:
        data = eng.decode_custom_token(token)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
    word = data["word"]
    t_id = eng.word_to_id[word]
    dist = eng._get_target_dist(t_id)
    return {
        "mode": "custom",
        "puzzle_token": token,
        "creator": data.get("creator", ""),
        "top1_score": eng.calibrate_score(dist.top1, 1, dist),
        "top1000_score": eng.calibrate_score(dist.top1000, 1000, dist),
    }


@app.post("/api/solo/guess")
def solo_guess(req: SoloGuessRequest) -> dict[str, Any]:
    eng = get_engine()
    try:
        data = eng.decode_custom_token(req.puzzle_token)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    target = data["word"]
    try:
        res = eng.score_word(target, req.word)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e).strip("'"))

    out = {
        "word": res["word"],
        "is_correct": res["is_correct"],
        "score": res["score"],
        "raw_similarity": res["raw_similarity"],
        "rank": res["rank"],
    }
    if res["is_correct"]:
        out["answer"] = target
        out["top_neighbors"] = eng.get_top_neighbors(target, k=15)
    return out


@app.post("/api/solo/hint")
def solo_hint(req: SoloHintRequest) -> dict[str, Any]:
    eng = get_engine()
    try:
        data = eng.decode_custom_token(req.puzzle_token)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
    target = data["word"]
    hint = eng.get_hint_word(target, req.best_rank, set(req.guessed_words))
    return hint


@app.post("/api/solo/giveup")
def solo_giveup(req: SoloGiveUpRequest) -> dict[str, Any]:
    eng = get_engine()
    try:
        data = eng.decode_custom_token(req.puzzle_token)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
    target = data["word"]
    return {
        "answer": target,
        "top_neighbors": eng.get_top_neighbors(target, k=20),
    }


# =============================================================================
# 1v1 Multiplayer Rooms (REST + WebSocket)
# =============================================================================


class CreateRoomRequest(BaseModel):
    player_id: str = Field(..., min_length=4, max_length=64)
    nickname: str = Field(default="플레이어 1", max_length=16)
    config: dict[str, Any] = Field(default_factory=dict)


@app.post("/api/rooms")
def create_room(req: CreateRoomRequest) -> dict[str, Any]:
    rm = get_rooms()
    room = rm.create_room(req.player_id, req.nickname, req.config)
    return {
        "room_code": room.code,
        "mode": room.config.mode,
    }


@app.get("/api/rooms/{code}")
def get_room_info(code: str) -> dict[str, Any]:
    rm = get_rooms()
    room = rm.get_room(code)
    if not room:
        raise HTTPException(status_code=404, detail="존재하지 않는 방 코드입니다.")
    return {
        "room_code": room.code,
        "mode": room.config.mode,
        "status": room.status,
        "player_count": len(room.players),
        "players": [room.players[pid].nickname for pid in room.player_order],
    }


@app.websocket("/ws/rooms/{code}")
async def room_websocket(
    ws: WebSocket,
    code: str,
    player_id: str = Query(..., min_length=4, max_length=64),
    nickname: str = Query(default="플레이어", max_length=16),
):
    rm = get_rooms()
    await ws.accept()
    try:
        room = await rm.connect(code, player_id, nickname, ws)
    except (KeyError, ValueError) as e:
        await ws.send_json({"type": "fatal_error", "message": str(e).strip("'")})
        await ws.close(code=4000)
        return

    try:
        while True:
            data = await ws.receive_json()
            if data.get("action") == "ping":
                await ws.send_json({"type": "pong"})
                continue
            await rm.handle_action(room, player_id, data)
    except WebSocketDisconnect:
        await rm.disconnect(code, player_id, ws)
    except Exception:
        await rm.disconnect(code, player_id, ws)
