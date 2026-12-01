"""
Real-time 1v1 multiplayer room manager supporting:
  1) Hidden Word (Devil's Plan S3 rules: envelope/free pick, hints + AI similarity,
     95% instant cutoff, 3-attempt guessing, 2 rounds with x2 multiplier in R2)
  2) Versus Race (1v1 Kkomantle race: cross-set or common target, live opponent best-score bar)
"""
from __future__ import annotations

import asyncio
import random
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from .similarity import SimilarityEngine

ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_room_code(existing: set[str], length: int = 6) -> str:
    for _ in range(100):
        code = "".join(random.choices(ROOM_ALPHABET, k=length))
        if code not in existing:
            return code
    raise RuntimeError("Failed to generate unique room code")


@dataclass
class RoomConfig:
    mode: str = "hidden_word"  # "hidden_word" | "versus_race"
    # Hidden Word options
    total_rounds: int = 2
    selection_mode: str = "envelope"  # "envelope" | "free"
    hint_time_sec: int = 180
    max_hints: int = 8
    guess_time_sec: int = 75
    max_guesses: int = 3
    threshold_95: bool = True
    reveal_guess_similarity: bool = True
    # Versus Race options
    word_source: str = "cross"  # "cross" | "common"
    race_time_sec: int = 300

    def to_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "total_rounds": self.total_rounds,
            "selection_mode": self.selection_mode,
            "hint_time_sec": self.hint_time_sec,
            "max_hints": self.max_hints,
            "guess_time_sec": self.guess_time_sec,
            "max_guesses": self.max_guesses,
            "threshold_95": self.threshold_95,
            "reveal_guess_similarity": self.reveal_guess_similarity,
            "word_source": self.word_source,
            "race_time_sec": self.race_time_sec,
        }


@dataclass
class Player:
    player_id: str
    nickname: str
    ready: bool = False
    score: int = 0
    connected: bool = False
    ws: WebSocket | None = None


@dataclass
class HiddenWordTurn:
    turn_number: int
    round_num: int
    multiplier: int
    setter_id: str
    guesser_id: str
    phase: str = "selecting"  # selecting | hinting | guessing | turn_result
    phase_ends_at: float | None = None
    envelope: list[str] = field(default_factory=list)
    hidden_word: str | None = None
    hints: list[dict[str, Any]] = field(default_factory=list)
    guesses: list[dict[str, Any]] = field(default_factory=list)
    ended_by_95: bool = False
    setter_points: int = 0
    guesser_points: int = 0
    outcome: str | None = None  # guessed | defended | timeout
    next_ready: set[str] = field(default_factory=set)


@dataclass
class RaceState:
    phase: str = "selecting"  # selecting | racing | finished
    phase_ends_at: float | None = None
    started_at: float | None = None
    envelopes: dict[str, list[str]] = field(default_factory=dict)
    targets: dict[str, str] = field(default_factory=dict)  # player_id -> word they must guess
    submitted_for_opponent: set[str] = field(default_factory=set)
    guesses: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    progress: dict[str, dict[str, Any]] = field(default_factory=dict)
    winner_id: str | None = None
    win_reason: str | None = None


@dataclass
class Room:
    code: str
    host_id: str
    config: RoomConfig = field(default_factory=RoomConfig)
    status: str = "waiting"  # waiting | playing | finished
    players: dict[str, Player] = field(default_factory=dict)
    player_order: list[str] = field(default_factory=list)
    used_words: set[str] = field(default_factory=set)
    # Hidden Word state
    turns: list[HiddenWordTurn] = field(default_factory=list)
    current_turn_idx: int = -1
    # Versus Race state
    race: RaceState | None = None
    # Internal
    timer_task: asyncio.Task | None = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    @property
    def current_turn(self) -> HiddenWordTurn | None:
        if 0 <= self.current_turn_idx < len(self.turns):
            return self.turns[self.current_turn_idx]
        return None


class RoomManager:
    def __init__(self, engine: SimilarityEngine) -> None:
        self.engine = engine
        self.rooms: dict[str, Room] = {}

    def _cleanup_stale_rooms(self) -> None:
        now = time.time()
        stale = [
            code
            for code, r in self.rooms.items()
            if (now - r.updated_at > 3600) and not any(p.connected for p in r.players.values())
        ]
        for code in stale:
            self._cancel_timer(self.rooms[code])
            del self.rooms[code]

    def _cancel_timer(self, room: Room) -> None:
        if room.timer_task and not room.timer_task.done():
            room.timer_task.cancel()
        room.timer_task = None

    def _schedule_timer(self, room: Room, delay_sec: float, callback) -> None:
        self._cancel_timer(room)

        async def _runner() -> None:
            try:
                await asyncio.sleep(max(0.1, delay_sec))
                await callback()
            except asyncio.CancelledError:
                return

        room.timer_task = asyncio.create_task(_runner())

    def create_room(
        self,
        host_id: str,
        nickname: str,
        config_data: dict[str, Any] | None = None,
    ) -> Room:
        self._cleanup_stale_rooms()
        code = generate_room_code(set(self.rooms.keys()))
        cfg = RoomConfig()
        if config_data:
            self._apply_config(cfg, config_data)

        room = Room(code=code, host_id=host_id, config=cfg)
        p = Player(player_id=host_id, nickname=(nickname or "플레이어 1")[:14])
        room.players[host_id] = p
        room.player_order.append(host_id)
        self.rooms[code] = room
        return room

    def get_room(self, code: str) -> Room | None:
        return self.rooms.get(code.upper().strip())

    def join_room(self, code: str, player_id: str, nickname: str) -> Room:
        room = self.get_room(code)
        if not room:
            raise KeyError("존재하지 않는 방 코드입니다.")

        # Rejoin existing player
        if player_id in room.players:
            if nickname:
                room.players[player_id].nickname = nickname[:14]
            room.updated_at = time.time()
            return room

        if len(room.players) >= 2:
            raise ValueError("이미 2명이 가득 찬 방입니다.")
        if room.status != "waiting":
            raise ValueError("이미 게임이 진행 중인 방입니다.")

        p = Player(player_id=player_id, nickname=(nickname or "플레이어 2")[:14])
        room.players[player_id] = p
        room.player_order.append(player_id)
        room.updated_at = time.time()
        return room

    @staticmethod
    def _apply_config(cfg: RoomConfig, data: dict[str, Any]) -> None:
        if data.get("mode") in ("hidden_word", "versus_race"):
            cfg.mode = data["mode"]
        if "total_rounds" in data:
            cfg.total_rounds = max(1, min(3, int(data["total_rounds"])))
        if data.get("selection_mode") in ("envelope", "free"):
            cfg.selection_mode = data["selection_mode"]
        if "hint_time_sec" in data:
            cfg.hint_time_sec = max(30, min(600, int(data["hint_time_sec"])))
        if "max_hints" in data:
            cfg.max_hints = max(3, min(15, int(data["max_hints"])))
        if "guess_time_sec" in data:
            cfg.guess_time_sec = max(20, min(300, int(data["guess_time_sec"])))
        if "max_guesses" in data:
            cfg.max_guesses = max(1, min(5, int(data["max_guesses"])))
        if "threshold_95" in data:
            cfg.threshold_95 = bool(data["threshold_95"])
        if "reveal_guess_similarity" in data:
            cfg.reveal_guess_similarity = bool(data["reveal_guess_similarity"])
        if data.get("word_source") in ("cross", "common"):
            cfg.word_source = data["word_source"]
        if "race_time_sec" in data:
            cfg.race_time_sec = max(60, min(900, int(data["race_time_sec"])))

    async def connect(self, code: str, player_id: str, nickname: str, ws: WebSocket) -> Room:
        room = self.join_room(code, player_id, nickname)
        player = room.players[player_id]
        player.ws = ws
        player.connected = True
        room.updated_at = time.time()
        await self.broadcast_state(room)
        return room

    async def disconnect(self, code: str, player_id: str, ws: WebSocket) -> None:
        room = self.get_room(code)
        if not room or player_id not in room.players:
            return
        player = room.players[player_id]
        if player.ws is ws:
            player.ws = None
            player.connected = False
            room.updated_at = time.time()
            await self.broadcast_state(room)

    async def send_error(self, player: Player, message: str) -> None:
        if player.ws is not None:
            try:
                await player.ws.send_json({"type": "error", "message": message})
            except Exception:
                pass

    async def send_toast(self, room: Room, message: str, level: str = "info") -> None:
        for p in room.players.values():
            if p.ws is not None:
                try:
                    await p.ws.send_json({"type": "toast", "message": message, "level": level})
                except Exception:
                    pass

    def serialize_for(self, room: Room, viewer_id: str) -> dict[str, Any]:
        players_payload = [
            {
                "player_id": pid,
                "nickname": room.players[pid].nickname,
                "ready": room.players[pid].ready,
                "score": room.players[pid].score,
                "connected": room.players[pid].connected,
                "is_host": pid == room.host_id,
            }
            for pid in room.player_order
            if pid in room.players
        ]

        payload: dict[str, Any] = {
            "type": "state",
            "room_code": room.code,
            "status": room.status,
            "host_id": room.host_id,
            "viewer_id": viewer_id,
            "config": room.config.to_dict(),
            "players": players_payload,
            "server_time": time.time(),
        }

        if room.config.mode == "hidden_word":
            turn = room.current_turn
            if turn is not None:
                is_setter = viewer_id == turn.setter_id
                reveal_secret = is_setter or turn.phase == "turn_result" or room.status == "finished"
                payload["hidden_word_turn"] = {
                    "turn_number": turn.turn_number,
                    "total_turns": len(room.turns),
                    "round_num": turn.round_num,
                    "multiplier": turn.multiplier,
                    "setter_id": turn.setter_id,
                    "guesser_id": turn.guesser_id,
                    "role": "setter" if is_setter else "guesser",
                    "phase": turn.phase,
                    "phase_ends_at": turn.phase_ends_at,
                    "envelope": turn.envelope if is_setter else [],
                    "hidden_word": turn.hidden_word if reveal_secret else None,
                    "hints": turn.hints,
                    "guesses": turn.guesses,
                    "ended_by_95": turn.ended_by_95,
                    "setter_points": turn.setter_points,
                    "guesser_points": turn.guesser_points,
                    "outcome": turn.outcome,
                    "next_ready": list(turn.next_ready),
                }
            # Include completed turns history for recap
            history = []
            for t in room.turns:
                if t.phase == "turn_result" or room.status == "finished":
                    history.append(
                        {
                            "turn_number": t.turn_number,
                            "round_num": t.round_num,
                            "multiplier": t.multiplier,
                            "setter_id": t.setter_id,
                            "guesser_id": t.guesser_id,
                            "hidden_word": t.hidden_word,
                            "hints": t.hints,
                            "guesses": t.guesses,
                            "ended_by_95": t.ended_by_95,
                            "setter_points": t.setter_points,
                            "guesser_points": t.guesser_points,
                            "outcome": t.outcome,
                        }
                    )
            payload["history"] = history

        elif room.config.mode == "versus_race" and room.race is not None:
            race = room.race
            opp_ids = [pid for pid in room.player_order if pid != viewer_id]
            opp_id = opp_ids[0] if opp_ids else None
            reveal_targets = race.phase == "finished"
            payload["race"] = {
                "phase": race.phase,
                "phase_ends_at": race.phase_ends_at,
                "started_at": race.started_at,
                "my_envelope": race.envelopes.get(viewer_id, []),
                "i_submitted_word": viewer_id in race.submitted_for_opponent,
                "opponent_submitted_word": (opp_id in race.submitted_for_opponent) if opp_id else False,
                "my_guesses": race.guesses.get(viewer_id, []),
                "my_progress": race.progress.get(viewer_id, {}),
                "opponent_progress": race.progress.get(opp_id, {}) if opp_id else {},
                "winner_id": race.winner_id,
                "win_reason": race.win_reason,
                "revealed_targets": race.targets if reveal_targets else None,
            }

        return payload

    async def broadcast_state(self, room: Room) -> None:
        for pid, player in list(room.players.items()):
            if player.ws is not None:
                try:
                    await player.ws.send_json(self.serialize_for(room, pid))
                except Exception:
                    player.connected = False
                    player.ws = None

    async def handle_action(self, room: Room, player_id: str, msg: dict[str, Any]) -> None:
        room.updated_at = time.time()
        player = room.players[player_id]
        action = msg.get("action")

        if action == "update_config":
            if room.status != "waiting" or player_id != room.host_id:
                await self.send_error(player, "방장만 대기 중에 설정을 변경할 수 있습니다.")
                return
            self._apply_config(room.config, msg.get("config", {}))
            for p in room.players.values():
                p.ready = False
            await self.broadcast_state(room)

        elif action == "toggle_ready":
            if room.status != "waiting":
                return
            player.ready = not player.ready
            await self.broadcast_state(room)

        elif action == "start_game":
            if player_id != room.host_id:
                await self.send_error(player, "방장만 게임을 시작할 수 있습니다.")
                return
            if len(room.players) < 2:
                await self.send_error(player, "상대방이 입장해야 시작할 수 있습니다.")
                return
            await self._start_game(room)

        elif action == "rematch":
            if room.status != "finished":
                return
            self._cancel_timer(room)
            room.status = "waiting"
            room.turns = []
            room.current_turn_idx = -1
            room.race = None
            for p in room.players.values():
                p.score = 0
                p.ready = False
            await self.broadcast_state(room)

        # ---- Hidden Word actions ----
        elif action == "hw_select_word":
            await self._hw_select_word(room, player, str(msg.get("word", "")))

        elif action == "hw_submit_hint":
            await self._hw_submit_hint(room, player, str(msg.get("word", "")))

        elif action == "hw_finish_hints":
            await self._hw_finish_hints(room, player)

        elif action == "hw_submit_guess":
            await self._hw_submit_guess(room, player, str(msg.get("word", "")))

        elif action == "hw_next_turn":
            await self._hw_next_turn(room, player)

        # ---- Versus Race actions ----
        elif action == "race_set_word":
            await self._race_set_word(room, player, str(msg.get("word", "")))

        elif action == "race_guess":
            await self._race_guess(room, player, str(msg.get("word", "")))

        elif action == "race_give_up":
            await self._race_give_up(room, player)

    # =========================================================================
    # Game Start
    # =========================================================================

    async def _start_game(self, room: Room) -> None:
        self._cancel_timer(room)
        room.status = "playing"
        for p in room.players.values():
            p.score = 0
            p.ready = False

        if room.config.mode == "hidden_word":
            p1, p2 = room.player_order[0], room.player_order[1]
            room.turns = []
            turn_num = 1
            for r in range(1, room.config.total_rounds + 1):
                mult = 2 if r >= 2 else 1
                room.turns.append(
                    HiddenWordTurn(
                        turn_number=turn_num,
                        round_num=r,
                        multiplier=mult,
                        setter_id=p1,
                        guesser_id=p2,
                    )
                )
                turn_num += 1
                room.turns.append(
                    HiddenWordTurn(
                        turn_number=turn_num,
                        round_num=r,
                        multiplier=mult,
                        setter_id=p2,
                        guesser_id=p1,
                    )
                )
                turn_num += 1
            room.current_turn_idx = 0
            await self._hw_begin_selecting(room)

        else:  # versus_race
            p1, p2 = room.player_order[0], room.player_order[1]
            race = RaceState()
            for pid in (p1, p2):
                race.guesses[pid] = []
                race.progress[pid] = {
                    "attempts": 0,
                    "best_score": 0.0,
                    "best_rank": None,
                    "solved": False,
                    "solved_at": None,
                }
            room.race = race

            if room.config.word_source == "common":
                target = self.engine.get_random_answer(exclude=room.used_words)
                room.used_words.add(target)
                race.targets[p1] = target
                race.targets[p2] = target
                await self._race_begin_racing(room)
            else:
                env1 = self.engine.sample_envelope(5, exclude=room.used_words)
                env2 = self.engine.sample_envelope(5, exclude=room.used_words | set(env1))
                race.envelopes[p1] = env1
                race.envelopes[p2] = env2
                race.phase = "selecting"
                race.phase_ends_at = time.time() + 60
                self._schedule_timer(room, 60, lambda: self._race_select_timeout(room))
                await self.broadcast_state(room)

    # =========================================================================
    # Hidden Word Flow
    # =========================================================================

    async def _hw_begin_selecting(self, room: Room) -> None:
        turn = room.current_turn
        if turn is None:
            return
        turn.phase = "selecting"
        turn.envelope = self.engine.sample_envelope(5, exclude=room.used_words)
        turn.phase_ends_at = time.time() + 45
        self._schedule_timer(room, 45, lambda: self._hw_select_timeout(room, turn.turn_number))
        await self.broadcast_state(room)

    async def _hw_select_timeout(self, room: Room, turn_number: int) -> None:
        turn = room.current_turn
        if not turn or turn.turn_number != turn_number or turn.phase != "selecting":
            return
        # Auto-pick first word from envelope on timeout
        chosen = turn.envelope[0] if turn.envelope else self.engine.get_random_answer(room.used_words)
        turn.hidden_word = chosen
        room.used_words.add(chosen)
        await self.send_toast(room, "시간 초과로 후보 단어가 자동 선택되었습니다.", "warning")
        await self._hw_begin_hinting(room)

    async def _hw_select_word(self, room: Room, player: Player, raw_word: str) -> None:
        turn = room.current_turn
        if not turn or turn.phase != "selecting" or player.player_id != turn.setter_id:
            return
        word = self.engine.normalize_input(raw_word)
        if room.config.selection_mode == "envelope":
            if word not in turn.envelope:
                await self.send_error(player, "단어 봉투에 있는 5개 단어 중에서 선택해 주세요.")
                return
        else:
            if not self.engine.has_word(word):
                await self.send_error(player, f"사전에 등록되지 않은 단어입니다: '{word}'")
                return

        turn.hidden_word = word
        room.used_words.add(word)
        await self._hw_begin_hinting(room)

    async def _hw_begin_hinting(self, room: Room) -> None:
        turn = room.current_turn
        if not turn:
            return
        turn.phase = "hinting"
        turn.phase_ends_at = time.time() + room.config.hint_time_sec
        self._schedule_timer(
            room,
            room.config.hint_time_sec,
            lambda: self._hw_hint_timeout(room, turn.turn_number),
        )
        await self.broadcast_state(room)

    async def _hw_hint_timeout(self, room: Room, turn_number: int) -> None:
        turn = room.current_turn
        if not turn or turn.turn_number != turn_number or turn.phase != "hinting":
            return
        await self._hw_transition_to_guessing(room, reason="힌트 제한 시간이 종료되었습니다.")

    async def _hw_submit_hint(self, room: Room, player: Player, raw_word: str) -> None:
        turn = room.current_turn
        if not turn or turn.phase != "hinting" or player.player_id != turn.setter_id:
            return
        assert turn.hidden_word is not None

        word = self.engine.normalize_input(raw_word)
        if not word:
            return
        if any(h["word"] == word for h in turn.hints):
            await self.send_error(player, "이미 제시한 힌트 단어입니다.")
            return
        forbidden = self.engine.is_forbidden_hint(turn.hidden_word, word)
        if forbidden:
            await self.send_error(player, forbidden)
            return
        if not self.engine.has_word(word):
            await self.send_error(player, f"사전에 등록되지 않은 단어입니다: '{word}'")
            return

        res = self.engine.score_word(turn.hidden_word, word)
        hint_entry = {
            "seq": len(turn.hints) + 1,
            "word": res["word"],
            "score": res["score"],
            "raw_similarity": res["raw_similarity"],
            "rank": res["rank"],
            "is_95_plus": res["is_95_plus"],
        }
        turn.hints.append(hint_entry)

        # Check 95% immediate cutoff rule!
        if room.config.threshold_95 and res["score"] >= 95.0:
            turn.ended_by_95 = True
            await self._hw_transition_to_guessing(
                room,
                reason=f"유사도 {res['score']:.1f}% 달성! 95% 룰로 힌트 제시가 즉시 종료됩니다.",
            )
            return

        if len(turn.hints) >= room.config.max_hints:
            await self._hw_transition_to_guessing(
                room,
                reason=f"최대 힌트 {room.config.max_hints}개를 모두 제시했습니다. 정답 유추를 시작합니다!",
            )
            return

        await self.broadcast_state(room)

    async def _hw_finish_hints(self, room: Room, player: Player) -> None:
        turn = room.current_turn
        if not turn or turn.phase != "hinting" or player.player_id != turn.setter_id:
            return
        if len(turn.hints) < 1:
            await self.send_error(player, "최소 1개 이상의 힌트를 제시해야 합니다.")
            return
        await self._hw_transition_to_guessing(room, reason="출제자가 힌트 제시를 마쳤습니다.")

    async def _hw_transition_to_guessing(self, room: Room, reason: str) -> None:
        turn = room.current_turn
        if not turn or turn.phase != "hinting":
            return
        assert turn.hidden_word is not None

        # Anti-stall safeguard: if setter gave 0 hints before timeout, auto-reveal 1 warm hint
        if len(turn.hints) == 0:
            auto = self.engine.get_hint_word(turn.hidden_word, best_rank=150, guessed_words=set())
            turn.hints.append(
                {
                    "seq": 1,
                    "word": auto["word"],
                    "score": auto["score"],
                    "raw_similarity": auto["raw_similarity"],
                    "rank": auto["rank"],
                    "is_95_plus": auto["score"] >= 95.0,
                    "auto": True,
                }
            )

        turn.phase = "guessing"
        turn.phase_ends_at = time.time() + room.config.guess_time_sec
        self._schedule_timer(
            room,
            room.config.guess_time_sec,
            lambda: self._hw_guess_timeout(room, turn.turn_number),
        )
        await self.send_toast(room, reason, "warning" if turn.ended_by_95 else "info")
        await self.broadcast_state(room)

    async def _hw_guess_timeout(self, room: Room, turn_number: int) -> None:
        turn = room.current_turn
        if not turn or turn.turn_number != turn_number or turn.phase != "guessing":
            return
        await self._hw_finalize_turn(room, outcome="timeout")

    async def _hw_submit_guess(self, room: Room, player: Player, raw_word: str) -> None:
        turn = room.current_turn
        if not turn or turn.phase != "guessing" or player.player_id != turn.guesser_id:
            return
        assert turn.hidden_word is not None

        word = self.engine.normalize_input(raw_word)
        if not word:
            return
        if any(g["word"] == word for g in turn.guesses):
            await self.send_error(player, "이미 시도한 단어입니다.")
            return
        if not self.engine.has_word(word):
            await self.send_error(player, f"사전에 등록되지 않은 단어입니다: '{word}'")
            return

        res = self.engine.score_word(turn.hidden_word, word)
        attempt = len(turn.guesses) + 1
        guess_entry = {
            "attempt": attempt,
            "word": res["word"],
            "is_correct": res["is_correct"],
            "score": res["score"] if (room.config.reveal_guess_similarity or res["is_correct"]) else None,
            "rank": res["rank"] if (room.config.reveal_guess_similarity or res["is_correct"]) else None,
        }
        turn.guesses.append(guess_entry)

        if res["is_correct"]:
            await self._hw_finalize_turn(room, outcome="guessed")
            return

        if len(turn.guesses) >= room.config.max_guesses:
            await self._hw_finalize_turn(room, outcome="defended")
            return

        await self.broadcast_state(room)

    async def _hw_finalize_turn(self, room: Room, outcome: str) -> None:
        self._cancel_timer(room)
        turn = room.current_turn
        if not turn or turn.phase == "turn_result":
            return
        turn.phase = "turn_result"
        turn.phase_ends_at = None
        turn.outcome = outcome

        # Scoring (Devil's Plan style: faster guess = more attack points, more blocks = more defense points)
        attack_table = {1: 6, 2: 3, 3: 1}
        defense_cum = {0: 0, 1: 1, 2: 3, 3: 6}

        if outcome == "guessed":
            attempts_used = len(turn.guesses)
            wrong_count = attempts_used - 1
            base_guesser = attack_table.get(attempts_used, 1)
            base_setter = defense_cum.get(min(wrong_count, 3), 3)
        else:
            # Guesser failed all attempts or timed out -> full defense
            base_guesser = 0
            base_setter = 6

        turn.guesser_points = base_guesser * turn.multiplier
        turn.setter_points = base_setter * turn.multiplier

        room.players[turn.guesser_id].score += turn.guesser_points
        room.players[turn.setter_id].score += turn.setter_points

        # If this was the very last turn, finish the match
        if room.current_turn_idx >= len(room.turns) - 1:
            room.status = "finished"

        await self.broadcast_state(room)

    async def _hw_next_turn(self, room: Room, player: Player) -> None:
        turn = room.current_turn
        if not turn or turn.phase != "turn_result" or room.status != "playing":
            return
        turn.next_ready.add(player.player_id)
        # Advance once both players click next (or host forces after at least 1 click if opponent disconnected)
        opp_connected = all(p.connected for p in room.players.values())
        if len(turn.next_ready) >= 2 or (not opp_connected and player.player_id == room.host_id):
            room.current_turn_idx += 1
            if room.current_turn_idx >= len(room.turns):
                room.status = "finished"
                await self.broadcast_state(room)
            else:
                await self._hw_begin_selecting(room)
        else:
            await self.broadcast_state(room)

    # =========================================================================
    # Versus Race (1v1 Kkomantle) Flow
    # =========================================================================

    async def _race_select_timeout(self, room: Room) -> None:
        race = room.race
        if not race or race.phase != "selecting":
            return
        p1, p2 = room.player_order[0], room.player_order[1]
        for setter, receiver in ((p1, p2), (p2, p1)):
            if setter not in race.submitted_for_opponent:
                env = race.envelopes.get(setter, [])
                word = env[0] if env else self.engine.get_random_answer(room.used_words)
                race.targets[receiver] = word
                room.used_words.add(word)
                race.submitted_for_opponent.add(setter)
        await self.send_toast(room, "시간 초과로 미선택 단어가 자동 배정되었습니다.", "warning")
        await self._race_begin_racing(room)

    async def _race_set_word(self, room: Room, player: Player, raw_word: str) -> None:
        race = room.race
        if not race or race.phase != "selecting":
            return
        if player.player_id in race.submitted_for_opponent:
            return
        word = self.engine.normalize_input(raw_word)
        if room.config.selection_mode == "envelope":
            if word not in race.envelopes.get(player.player_id, []):
                await self.send_error(player, "제시된 5개 후보 단어 중에서 선택해 주세요.")
                return
        else:
            if not self.engine.has_word(word):
                await self.send_error(player, f"사전에 등록되지 않은 단어입니다: '{word}'")
                return

        opp_id = [pid for pid in room.player_order if pid != player.player_id][0]
        race.targets[opp_id] = word
        room.used_words.add(word)
        race.submitted_for_opponent.add(player.player_id)

        if len(race.submitted_for_opponent) >= 2:
            await self._race_begin_racing(room)
        else:
            await self.broadcast_state(room)

    async def _race_begin_racing(self, room: Room) -> None:
        race = room.race
        if not race:
            return
        race.phase = "racing"
        race.started_at = time.time()
        race.phase_ends_at = race.started_at + room.config.race_time_sec
        self._schedule_timer(room, room.config.race_time_sec, lambda: self._race_timeout(room))
        await self.send_toast(room, "레이스 시작! 상대방보다 먼저 숨겨진 단어를 맞히세요!", "info")
        await self.broadcast_state(room)

    async def _race_guess(self, room: Room, player: Player, raw_word: str) -> None:
        race = room.race
        if not race or race.phase != "racing":
            return
        pid = player.player_id
        target = race.targets.get(pid)
        if not target:
            return

        word = self.engine.normalize_input(raw_word)
        if not word:
            return
        if any(g["word"] == word for g in race.guesses[pid]):
            await self.send_error(player, "이미 입력한 단어입니다.")
            return
        if not self.engine.has_word(word):
            await self.send_error(player, f"사전에 등록되지 않은 단어입니다: '{word}'")
            return

        res = self.engine.score_word(target, word)
        entry = {
            "seq": len(race.guesses[pid]) + 1,
            "word": res["word"],
            "is_correct": res["is_correct"],
            "score": res["score"],
            "rank": res["rank"],
            "raw_similarity": res["raw_similarity"],
        }
        race.guesses[pid].append(entry)

        prog = race.progress[pid]
        prog["attempts"] = len(race.guesses[pid])
        if res["score"] > prog["best_score"]:
            prog["best_score"] = res["score"]
        if res["rank"] is not None:
            if prog["best_rank"] is None or res["rank"] < prog["best_rank"]:
                prog["best_rank"] = res["rank"]

        if res["is_correct"]:
            prog["solved"] = True
            prog["solved_at"] = time.time()
            race.winner_id = pid
            race.win_reason = f"{player.nickname}님이 {prog['attempts']}번 만에 정답을 맞혔습니다!"
            player.score += 1
            await self._race_finish(room)
            return

        await self.broadcast_state(room)

    async def _race_give_up(self, room: Room, player: Player) -> None:
        race = room.race
        if not race or race.phase != "racing":
            return
        opp_id = [pid for pid in room.player_order if pid != player.player_id][0]
        race.winner_id = opp_id
        race.win_reason = f"{player.nickname}님이 기권하여 {room.players[opp_id].nickname}님이 승리했습니다."
        room.players[opp_id].score += 1
        await self._race_finish(room)

    async def _race_timeout(self, room: Room) -> None:
        race = room.race
        if not race or race.phase != "racing":
            return
        p1, p2 = room.player_order[0], room.player_order[1]
        s1 = race.progress[p1]["best_score"]
        s2 = race.progress[p2]["best_score"]
        if s1 > s2:
            race.winner_id = p1
            race.win_reason = f"시간 종료! 최고 유사도({s1:.1f}% vs {s2:.1f}%)로 {room.players[p1].nickname}님 승리!"
            room.players[p1].score += 1
        elif s2 > s1:
            race.winner_id = p2
            race.win_reason = f"시간 종료! 최고 유사도({s2:.1f}% vs {s1:.1f}%)로 {room.players[p2].nickname}님 승리!"
            room.players[p2].score += 1
        else:
            race.winner_id = None
            race.win_reason = f"시간 종료! 최고 유사도({s1:.1f}%) 동점으로 무승부입니다."
        await self._race_finish(room)

    async def _race_finish(self, room: Room) -> None:
        self._cancel_timer(room)
        if room.race:
            room.race.phase = "finished"
            room.race.phase_ends_at = None
        room.status = "finished"
        await self.broadcast_state(room)
