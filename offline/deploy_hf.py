#!/usr/bin/env python3
"""
Upload /home/okys515/hidden-word-game/hf-space to a Hugging Face Docker Space.
Reads HF_TOKEN exclusively from the process environment (never printed or persisted).
Outputs ONLY the resulting Space public URL on the last line with prefix 'BACKEND_URL='.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from huggingface_hub import HfApi


def main() -> None:
    token = os.environ.get("HF_TOKEN", "").strip()
    if not token:
        print("ERROR: HF_TOKEN is empty.", file=sys.stderr)
        sys.exit(1)

    space_name = os.environ.get("HF_SPACE_NAME", "hidden-word-api").strip()
    folder = Path("/home/okys515/hidden-word-game/hf-space")
    if not (folder / "data" / "embeddings.i8.bin").exists():
        print(f"ERROR: Missing embedding file in {folder}", file=sys.stderr)
        sys.exit(1)

    api = HfApi(token=token)
    me = api.whoami()
    username = me["name"]
    repo_id = f"{username}/{space_name}"
    print(f"[HF] Authenticated as '{username}'. Creating/updating Space '{repo_id}'...", file=sys.stderr)

    try:
        api.create_repo(
            repo_id=repo_id,
            repo_type="space",
            space_sdk="docker",
            private=False,
            exist_ok=True,
        )
    except Exception as e:
        # If the Space already exists (e.g. created manually via web UI), proceed to upload
        try:
            api.space_info(repo_id=repo_id)
            print(f"[HF] Space '{repo_id}' already exists; proceeding to upload...", file=sys.stderr)
        except Exception:
            print(
                f"\n[오류] Hugging Face 토큰에 Space 생성 권한이 없습니다 ({e}).\n"
                f"해결: https://huggingface.co/settings/tokens -> '+ Create new token' -> 상단 탭 중 'Write'를 선택해 새 토큰을 발급해 주세요!",
                file=sys.stderr,
            )
            sys.exit(1)

    print(f"[HF] Uploading {folder} (33 MB, LFS handled automatically)...", file=sys.stderr)
    api.upload_folder(
        folder_path=str(folder),
        repo_id=repo_id,
        repo_type="space",
        commit_message="Deploy Hidden Word & Kkomantle FastAPI backend",
    )

    info = api.space_info(repo_id=repo_id)
    host = getattr(info, "host", None)
    if host:
        backend_url = host if host.startswith("http") else f"https://{host}"
    else:
        slug = f"{username}-{space_name}".lower().replace("_", "-")
        backend_url = f"https://{slug}.hf.space"

    backend_url = backend_url.rstrip("/")
    print(f"[HF] Space URL: https://huggingface.co/spaces/{repo_id}", file=sys.stderr)
    print(f"BACKEND_URL={backend_url}")


if __name__ == "__main__":
    main()
