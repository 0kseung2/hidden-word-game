#!/usr/bin/env python3
"""
One-time offline embedding extraction on the local H100 server.
Uses nlpai-lab/KURE-v1 (Korean SOTA embedding model based on BGE-M3)
via HuggingFace Transformers (CLS pooling + mean-centering + L2 normalization),
and packages compact int8-quantized embeddings (~30 MB) for CPU-only runtime.

Outputs (written to /home/okys515/hidden-word-game/data):
  - embeddings.i8.bin : int8 matrix (N, D)
  - scales.f32.bin    : float32 per-row dequantization scales (N,)
  - meta.json         : model info, N, D, calibration stats
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import torch
from transformers import AutoModel, AutoTokenizer

MODEL_ID = "nlpai-lab/KURE-v1"
DATA_DIR = Path("/home/okys515/hidden-word-game/data")
BATCH_SIZE = 512


@torch.inference_mode()
def encode_words(
    words: list[str],
    tokenizer,
    model,
    device: torch.device,
    prefix: str = "",
) -> np.ndarray:
    all_vecs = []
    texts = [f"{prefix}{w}" for w in words] if prefix else words
    for start in range(0, len(texts), BATCH_SIZE):
        batch = texts[start : start + BATCH_SIZE]
        enc = tokenizer(
            batch,
            padding=True,
            truncation=True,
            max_length=32,
            return_tensors="pt",
        ).to(device)
        out = model(**enc)
        # KURE-v1 / BGE-M3 uses CLS token pooling followed by L2 normalization
        cls_emb = out.last_hidden_state[:, 0]
        cls_emb = torch.nn.functional.normalize(cls_emb, p=2, dim=-1)
        all_vecs.append(cls_emb.float().cpu().numpy())
    return np.concatenate(all_vecs, axis=0)


def center_and_normalize(vecs: np.ndarray) -> np.ndarray:
    """Remove global mean vector (anisotropy reduction) and L2 re-normalize."""
    mean_vec = vecs.mean(axis=0, keepdims=True)
    centered = vecs - mean_vec
    norms = np.linalg.norm(centered, axis=1, keepdims=True)
    norms = np.maximum(norms, 1e-8)
    return (centered / norms).astype(np.float32)


def quantize_int8(vecs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Symmetric per-row int8 quantization (negligible cosine error < 0.0005)."""
    max_abs = np.max(np.abs(vecs), axis=1).astype(np.float32)
    scales = np.maximum(max_abs / 127.0, 1e-8).astype(np.float32)
    q = np.clip(np.rint(vecs / scales[:, None]), -127, 127).astype(np.int8)
    return q, scales


def dequantize_int8(q: np.ndarray, scales: np.ndarray) -> np.ndarray:
    vecs = q.astype(np.float32) * scales[:, None]
    norms = np.linalg.norm(vecs, axis=1, keepdims=True)
    return vecs / np.maximum(norms, 1e-8)


def evaluate_sample_words(words: list[str], vecs: np.ndarray, label: str) -> None:
    w2i = {w: i for i, w in enumerate(words)}
    probes = ["사과", "우주", "커피", "소설", "병원", "축구", "겨울", "고양이", "바다", "영화"]
    print(f"\n===== Sample Nearest Neighbors ({label}) =====")
    for p in probes:
        if p not in w2i:
            continue
        idx = w2i[p]
        sims = vecs @ vecs[idx]
        order = np.argsort(-sims)
        top10 = [(words[j], round(float(sims[j]), 3)) for j in order[1:11]]
        r100 = round(float(sims[order[100]]), 3)
        r1000 = round(float(sims[order[1000]]), 3)
        med = round(float(np.median(sims)), 3)
        print(f"[{p}] top10={top10[:7]} | r100={r100}, r1000={r1000}, med={med}")


def main() -> None:
    vocab_path = DATA_DIR / "vocab.json"
    with open(vocab_path, encoding="utf-8") as f:
        vocab = json.load(f)
    words = [entry["word"] for entry in vocab]
    print(f"Loaded {len(words)} words from {vocab_path}")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Loading model {MODEL_ID} on {device}...")
    t0 = time.time()
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = AutoModel.from_pretrained(
        MODEL_ID,
        torch_dtype=torch.bfloat16 if device.type == "cuda" else torch.float32,
    ).to(device)
    model.eval()
    print(f"Model loaded in {time.time() - t0:.1f}s")

    t1 = time.time()
    raw_vecs = encode_words(words, tokenizer, model, device)
    print(f"Encoded {len(words)} words -> shape {raw_vecs.shape} in {time.time() - t1:.1f}s")

    evaluate_sample_words(words, raw_vecs, "RAW KURE-v1")

    centered_vecs = center_and_normalize(raw_vecs)
    evaluate_sample_words(words, centered_vecs, "CENTERED KURE-v1")

    # Quantize centered vectors to int8 and measure reconstruction error
    q_vecs, scales = quantize_int8(centered_vecs)
    recon = dequantize_int8(q_vecs, scales)
    # Check cosine error on random 500 pairs
    rng = np.random.default_rng(42)
    a = rng.integers(0, len(words), size=1000)
    b = rng.integers(0, len(words), size=1000)
    exact_sim = np.sum(centered_vecs[a] * centered_vecs[b], axis=1)
    quant_sim = np.sum(recon[a] * recon[b], axis=1)
    max_err = float(np.max(np.abs(exact_sim - quant_sim)))
    mean_err = float(np.mean(np.abs(exact_sim - quant_sim)))
    print(f"\nInt8 quantization cosine error: mean={mean_err:.6f}, max={max_err:.6f}")

    # Save binary artifacts
    q_path = DATA_DIR / "embeddings.i8.bin"
    s_path = DATA_DIR / "scales.f32.bin"
    meta_path = DATA_DIR / "meta.json"

    q_vecs.tofile(q_path)
    scales.tofile(s_path)

    # Compute global distribution quantiles on 200 answer candidates for calibration reference
    ans_indices = [e["id"] for e in vocab if e["is_answer_candidate"]][:200]
    sample_sims = centered_vecs[ans_indices] @ centered_vecs.T
    # Sort each row descending (skip self at col 0)
    sorted_sims = np.sort(sample_sims, axis=1)[:, ::-1]
    calib = {
        "top1_mean": round(float(np.mean(sorted_sims[:, 1])), 4),
        "top5_mean": round(float(np.mean(sorted_sims[:, 5])), 4),
        "top10_mean": round(float(np.mean(sorted_sims[:, 10])), 4),
        "top50_mean": round(float(np.mean(sorted_sims[:, 50])), 4),
        "top200_mean": round(float(np.mean(sorted_sims[:, 200])), 4),
        "top1000_mean": round(float(np.mean(sorted_sims[:, 1000])), 4),
        "median_mean": round(float(np.mean(sorted_sims[:, len(words) // 2])), 4),
    }

    meta = {
        "model_id": MODEL_ID,
        "vocab_size": int(q_vecs.shape[0]),
        "dim": int(q_vecs.shape[1]),
        "quantization": "int8_per_row",
        "centered": True,
        "calibration_ref": calib,
        "files": {
            "vocab": "vocab.json",
            "embeddings": "embeddings.i8.bin",
            "scales": "scales.f32.bin",
        },
    }
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    print(
        f"\nSaved artifacts:\n"
        f"  - {q_path} ({q_path.stat().st_size / 1024 / 1024:.2f} MB)\n"
        f"  - {s_path} ({s_path.stat().st_size / 1024:.1f} KB)\n"
        f"  - {meta_path}\n"
        f"Calibration ref: {calib}"
    )


if __name__ == "__main__":
    main()
