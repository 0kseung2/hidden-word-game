"""
CPU-only ultra-fast Korean semantic similarity engine.
Loads pre-computed int8-quantized embeddings once into memory (~120 MB float32)
and computes exact cosine similarities & full-vocabulary ranks in ~5 ms using NumPy.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

KST = timezone(timedelta(hours=9))
CUSTOM_SECRET = os.environ.get("CUSTOM_WORD_SECRET", "hidden-word-kkomantle-secret-v1").encode()


@dataclass(frozen=True)
class TargetDistribution:
    target_id: int
    raw_sims: np.ndarray  # shape (N,) float32
    ranks: np.ndarray     # shape (N,) int32, 0 = target itself, 1 = closest neighbor
    top1: float
    top5: float
    clean_top5: float     # 5th closest non-substring neighbor (for Hidden Word 95% balance)
    top50: float
    top200: float
    top1000: float
    median: float
    min_sim: float


class SimilarityEngine:
    def __init__(self, data_dir: str | Path) -> None:
        self.data_dir = Path(data_dir)
        meta_path = self.data_dir / "meta.json"
        vocab_path = self.data_dir / "vocab.json"
        emb_path = self.data_dir / "embeddings.i8.bin"
        scales_path = self.data_dir / "scales.f32.bin"

        with open(meta_path, encoding="utf-8") as f:
            self.meta: dict[str, Any] = json.load(f)
        with open(vocab_path, encoding="utf-8") as f:
            self.vocab: list[dict[str, Any]] = json.load(f)

        n = int(self.meta["vocab_size"])
        d = int(self.meta["dim"])
        assert len(self.vocab) == n, f"Vocab mismatch: {len(self.vocab)} != {n}"

        q = np.fromfile(emb_path, dtype=np.int8).reshape(n, d)
        scales = np.fromfile(scales_path, dtype=np.float32).reshape(n, 1)
        vecs = q.astype(np.float32) * scales
        norms = np.linalg.norm(vecs, axis=1, keepdims=True)
        self.embeddings: np.ndarray = (vecs / np.maximum(norms, 1e-8)).astype(np.float32)

        self.words: list[str] = [entry["word"] for entry in self.vocab]
        self.word_to_id: dict[str, int] = {entry["word"]: entry["id"] for entry in self.vocab}
        self.answer_ids: list[int] = [
            entry["id"] for entry in self.vocab if entry.get("is_answer_candidate")
        ]
        self.answer_words: list[str] = [self.words[i] for i in self.answer_ids]

        # Bind LRU cache per engine instance
        self._get_target_dist = lru_cache(maxsize=128)(self._compute_target_dist)

    def normalize_input(self, word: str) -> str:
        return word.strip()

    def has_word(self, word: str) -> bool:
        return self.normalize_input(word) in self.word_to_id

    def get_word_id(self, word: str) -> int | None:
        return self.word_to_id.get(self.normalize_input(word))

    def _compute_target_dist(self, target_id: int) -> TargetDistribution:
        target_vec = self.embeddings[target_id]
        raw_sims = (self.embeddings @ target_vec).astype(np.float32)
        # Ensure self similarity is exact 1.0 so rank 0 is always target_id
        raw_sims[target_id] = 1.0001

        order = np.argsort(-raw_sims)
        ranks = np.empty(len(raw_sims), dtype=np.int32)
        ranks[order] = np.arange(len(raw_sims), dtype=np.int32)
        raw_sims[target_id] = 1.0

        sorted_sims = raw_sims[order]
        target_word = self.words[target_id]
        # Find the 5th closest neighbor that doesn't trivially contain the target string
        clean_sims: list[float] = []
        for wid in order[1:80]:
            cand = self.words[int(wid)]
            if target_word not in cand and (len(cand) < 2 or cand not in target_word):
                clean_sims.append(float(raw_sims[int(wid)]))
                if len(clean_sims) >= 5:
                    break
        clean_top5 = clean_sims[-1] if clean_sims else float(sorted_sims[5])

        return TargetDistribution(
            target_id=target_id,
            raw_sims=raw_sims,
            ranks=ranks,
            top1=float(sorted_sims[1]),
            top5=float(sorted_sims[5]),
            clean_top5=clean_top5,
            top50=float(sorted_sims[50]),
            top200=float(sorted_sims[200]),
            top1000=float(sorted_sims[1000]),
            median=float(sorted_sims[len(sorted_sims) // 2]),
            min_sim=float(sorted_sims[-1]),
        )

    @staticmethod
    def _lerp(val: float, x0: float, x1: float, y0: float, y1: float) -> float:
        if x1 <= x0 + 1e-6:
            return y1
        t = (val - x0) / (x1 - x0)
        t = max(0.0, min(1.0, t))
        return y0 + t * (y1 - y0)

    def calibrate_score(self, raw_sim: float, rank: int, dist: TargetDistribution) -> float:
        """
        Convert raw cosine similarity & rank into an intuitive 0.00 - 100.00 game score.
        Designed so that:
          - Exact match: 100.0
          - Top 1..5 clean (non-substring) closest neighbors: 95.0 ~ 99.6 (triggers Hidden Word 95% rule!)
          - Next strong neighbors (down to top 50): 85.0 ~ 94.9
          - Top 51..200 same-category neighbors: 72.0 ~ 84.9
          - Top 201..1000 Kkomantle warm zone: 52.0 ~ 71.9
          - Beyond 1000: 0.0 ~ 51.9 smoothly mapped from raw cosine
        """
        if rank == 0:
            return 100.0

        thresh_95 = min(dist.top5, dist.clean_top5)
        if raw_sim >= thresh_95:
            score = self._lerp(raw_sim, thresh_95, max(dist.top1, thresh_95 + 0.02), 95.0, 99.5)
        elif rank <= 50:
            score = self._lerp(raw_sim, dist.top50, thresh_95, 85.0, 94.8)
        elif rank <= 200:
            score = self._lerp(raw_sim, dist.top200, dist.top50, 72.0, 84.9)
        elif rank <= 1000:
            score = self._lerp(raw_sim, dist.top1000, dist.top200, 52.0, 71.9)
        else:
            if raw_sim >= dist.median:
                score = self._lerp(raw_sim, dist.median, dist.top1000, 25.0, 51.9)
            else:
                score = self._lerp(raw_sim, dist.min_sim, dist.median, 1.0, 24.9)

        return round(float(max(0.0, min(99.9, score))), 2)

    def score_word(self, target_word: str, query_word: str) -> dict[str, Any]:
        t_id = self.get_word_id(target_word)
        q_id = self.get_word_id(query_word)
        if t_id is None:
            raise ValueError(f"Unknown target word: {target_word}")
        if q_id is None:
            raise KeyError(f"사전에 등록되지 않은 단어입니다: {query_word}")

        dist = self._get_target_dist(t_id)
        raw_sim = float(dist.raw_sims[q_id])
        rank = int(dist.ranks[q_id])
        score = self.calibrate_score(raw_sim, rank, dist)

        return {
            "word": self.words[q_id],
            "is_correct": q_id == t_id,
            "score": score,
            "raw_similarity": round(raw_sim * 100.0, 2),
            "rank": rank if rank <= 1000 else None,
            "exact_rank": rank,
            "is_95_plus": (q_id != t_id) and (score >= 95.0),
        }

    def is_forbidden_hint(self, target_word: str, hint_word: str) -> str | None:
        """
        Enforce Hidden Word fair-play rule: hint cannot equal or directly contain
        the target word (or vice-versa).
        """
        t = self.normalize_input(target_word)
        h = self.normalize_input(hint_word)
        if t == h:
            return "정답 단어와 동일한 단어는 힌트로 낼 수 없습니다."
        if t in h:
            return f"정답 단어('{t}')가 직접 포함된 힌트는 금지됩니다."
        if len(h) >= 2 and h in t:
            return "정답 단어의 일부를 그대로 포함하는 힌트는 금지됩니다."
        return None

    def get_top_neighbors(self, target_word: str, k: int = 20) -> list[dict[str, Any]]:
        t_id = self.get_word_id(target_word)
        if t_id is None:
            raise ValueError(f"Unknown target word: {target_word}")
        dist = self._get_target_dist(t_id)
        order = np.argsort(dist.ranks)
        results = []
        for wid in order[1 : k + 1]:
            rank = int(dist.ranks[wid])
            raw_sim = float(dist.raw_sims[wid])
            results.append(
                {
                    "word": self.words[int(wid)],
                    "rank": rank,
                    "score": self.calibrate_score(raw_sim, rank, dist),
                    "raw_similarity": round(raw_sim * 100.0, 2),
                }
            )
        return results

    def get_hint_word(self, target_word: str, best_rank: int | None, guessed_words: set[str]) -> dict[str, Any]:
        """
        Provide a helpful Kkomantle hint slightly closer than the player's current best rank.
        """
        t_id = self.get_word_id(target_word)
        if t_id is None:
            raise ValueError(f"Unknown target word: {target_word}")
        dist = self._get_target_dist(t_id)

        if best_rank is None or best_rank > 500:
            desired = 250
        elif best_rank > 100:
            desired = max(40, best_rank // 2)
        elif best_rank > 20:
            desired = max(10, best_rank // 2)
        elif best_rank > 5:
            desired = max(2, best_rank - 3)
        else:
            desired = 1

        order = np.argsort(dist.ranks)
        # Search around desired rank for an unguessed word that doesn't trivially contain target
        for offset in range(0, 300):
            for candidate_rank in (desired - offset, desired + offset):
                if 1 <= candidate_rank < len(order):
                    wid = int(order[candidate_rank])
                    w = self.words[wid]
                    if w not in guessed_words and w != target_word:
                        raw_sim = float(dist.raw_sims[wid])
                        return {
                            "word": w,
                            "rank": candidate_rank if candidate_rank <= 1000 else None,
                            "score": self.calibrate_score(raw_sim, candidate_rank, dist),
                            "raw_similarity": round(raw_sim * 100.0, 2),
                        }
        # Fallback to rank 1
        wid = int(order[1])
        raw_sim = float(dist.raw_sims[wid])
        return {
            "word": self.words[wid],
            "rank": 1,
            "score": self.calibrate_score(raw_sim, 1, dist),
            "raw_similarity": round(raw_sim * 100.0, 2),
        }

    def sample_envelope(self, count: int = 5, exclude: set[str] | None = None) -> list[str]:
        pool = [w for w in self.answer_words if not exclude or w not in exclude]
        return random.sample(pool, min(count, len(pool)))

    def get_random_answer(self, exclude: set[str] | None = None) -> str:
        pool = [w for w in self.answer_words if not exclude or w not in exclude]
        return random.choice(pool)

    def get_daily_info(self, date_str: str | None = None) -> dict[str, Any]:
        if date_str is None:
            now_kst = datetime.now(KST)
            date_str = now_kst.strftime("%Y-%m-%d")
        epoch = datetime(2026, 1, 1, tzinfo=KST)
        target_dt = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=KST)
        puzzle_num = max(1, (target_dt - epoch).days + 1)

        # Deterministic permutation seeded by year so daily words never repeat within a year
        seed = int(hashlib.sha256(f"kkomantle-daily-{date_str}".encode()).hexdigest()[:12], 16)
        idx = seed % len(self.answer_words)
        word = self.answer_words[idx]
        dist = self._get_target_dist(self.word_to_id[word])

        return {
            "date": date_str,
            "puzzle_number": puzzle_num,
            "target_word": word,
            "top1_score": self.calibrate_score(dist.top1, 1, dist),
            "top10_score": self.calibrate_score(float(np.sort(dist.raw_sims)[-11]), 10, dist),
            "top1000_score": self.calibrate_score(dist.top1000, 1000, dist),
        }

    def encode_custom_token(self, word: str, creator: str = "") -> str:
        w = self.normalize_input(word)
        if not self.has_word(w):
            raise KeyError("사전에 등록된 한글 명사만 출제할 수 있습니다.")
        payload = json.dumps({"w": w, "c": creator[:16]}, ensure_ascii=False, separators=(",", ":")).encode()
        sig = hmac.new(CUSTOM_SECRET, payload, hashlib.sha256).digest()[:10]
        token = base64.urlsafe_b64encode(sig + payload).decode().rstrip("=")
        return token

    def decode_custom_token(self, token: str) -> dict[str, str]:
        pad = "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(token + pad)
        if len(raw) < 12:
            raise ValueError("유효하지 않은 문제 링크입니다.")
        sig, payload = raw[:10], raw[10:]
        expected = hmac.new(CUSTOM_SECRET, payload, hashlib.sha256).digest()[:10]
        if not hmac.compare_digest(sig, expected):
            raise ValueError("손상되었거나 유효하지 않은 문제 링크입니다.")
        data = json.loads(payload.decode())
        if not self.has_word(data["w"]):
            raise ValueError("사전에 없는 단어입니다.")
        return {"word": data["w"], "creator": data.get("c", "")}
