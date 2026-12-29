"""Crash-safe JSON persistence for Delta user state."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

DATA_DIR = Path("data")
DEMO_FIXTURE = Path(__file__).resolve().parent / "arjun" / "demo.json"
HANDLE_RE = re.compile(r"[a-z0-9_-]{1,32}")
EMPTY_STATE: dict[str, Any] = {"profile": {}, "entries": []}


class InvalidHandleError(ValueError):
    pass


def sanitize_handle(handle: str) -> str:
    cleaned = handle.strip().lower()
    if not HANDLE_RE.fullmatch(cleaned):
        raise InvalidHandleError("Handle must be 1–32 lowercase letters, numbers, dashes, or underscores.")
    return cleaned


def _path_for(handle: str) -> Path:
    return DATA_DIR / f"{sanitize_handle(handle)}.json"


def read_state(handle: str) -> dict[str, Any]:
    path = _path_for(handle)
    if not path.exists():
        if path.stem == "demo" and DEMO_FIXTURE.is_file():
            path = DEMO_FIXTURE
        else:
            return {"profile": {}, "entries": []}
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise RuntimeError("Could not read saved Delta data.") from exc
    if not isinstance(state, dict) or not isinstance(state.get("profile"), dict) or not isinstance(state.get("entries"), list):
        raise RuntimeError("Saved Delta data has an invalid format.")
    return state


def write_state(handle: str, state: dict[str, Any]) -> None:
    path = _path_for(handle)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    fd, temporary_path = tempfile.mkstemp(prefix=f".{path.stem}-", suffix=".tmp", dir=DATA_DIR)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as temporary_file:
            json.dump(state, temporary_file, ensure_ascii=False, indent=2)
            temporary_file.flush()
            os.fsync(temporary_file.fileno())
        os.replace(temporary_path, path)
    except OSError as exc:
        try:
            os.unlink(temporary_path)
        except OSError:
            pass
        raise RuntimeError("Could not save Delta data.") from exc
