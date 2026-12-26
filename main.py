"""FastAPI backend for Delta."""

from __future__ import annotations

import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

import storage
from scripts import pipeline

load_dotenv()
app = FastAPI(title="Delta")
IST = timezone(timedelta(hours=5, minutes=30), name="IST")
ALLOWED_AUDIO_EXTENSIONS = {".webm", ".wav", ".mp3"}


@app.exception_handler(storage.InvalidHandleError)
async def invalid_handle(_: Request, error: storage.InvalidHandleError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"error": str(error)})


@app.exception_handler(HTTPException)
async def http_error(_: Request, error: HTTPException) -> JSONResponse:
    message = error.detail if isinstance(error.detail, str) else "Request failed."
    return JSONResponse(status_code=error.status_code, content={"error": message})


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
    first_error = error.errors()[0]
    message = first_error.get("msg", "Invalid request.")
    return JSONResponse(status_code=422, content={"error": message})


def api_error(status_code: int, message: str) -> None:
    raise HTTPException(status_code=status_code, detail=message)


def run_entry_pipeline(audio_path: Path, profile: dict[str, str], previous_entry: dict[str, Any] | None) -> dict[str, Any]:
    """Compose the existing pipeline functions for an API entry request."""
    client = pipeline.client_from_environment()
    text = pipeline.transcribe(client, audio_path).strip()
    if not text:
        api_error(422, "We couldn't hear any speech. Please record again.")
    try:
        reflection = pipeline.reflection(client, text, profile, previous_entry)
    except pipeline.InvalidReflectionError:
        try:
            reflection = pipeline.reflection(client, text, profile, previous_entry)
        except pipeline.InvalidReflectionError:
            api_error(500, "Reflection service returned invalid JSON. Please try again.")
    comparison = pipeline.verdict(client, text, previous_entry) if previous_entry else {"verdict": None, "score": None}
    return {"text": text, **reflection, **comparison}


def compute_pattern(entries: list[dict[str, Any]], profile: dict[str, str]) -> str:
    return pipeline.pattern(pipeline.client_from_environment(), entries[-5:], profile)


def speak_text(text: str) -> str:
    """Generate ephemeral Bulbul audio; callers receive the provider's base64 WAV."""
    client = pipeline.client_from_environment()
    response = client.text_to_speech.convert(
        text=text,
        language_code="en-IN",
        model="bulbul:v4-flash",
        speaker="shubh_enhi_ads",
        output_audio_codec="wav",
    )
    if not response.audios:
        raise RuntimeError("Bulbul did not return audio.")
    return response.audios[0]


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


@app.get("/state")
def get_state(handle: str) -> dict[str, Any]:
    return storage.read_state(handle)


@app.post("/profile")
def save_profile(body: dict[str, Any]) -> dict[str, bool]:
    handle = body.get("handle")
    answers = body.get("answers")
    expected = {"working_on", "good_day", "putting_off", "wake_time"}
    if not isinstance(handle, str) or not isinstance(answers, dict):
        api_error(400, "Provide a handle and answers object.")
    if set(answers) != expected or not all(isinstance(answers[key], str) for key in expected):
        api_error(400, "Answers must contain the four onboarding fields as strings.")
    normalized = storage.sanitize_handle(handle)
    state = storage.read_state(normalized)
    state["profile"] = {key: answers[key] for key in expected}
    storage.write_state(normalized, state)
    return {"ok": True}


@app.post("/speak")
def speak(body: dict[str, Any]) -> dict[str, str]:
    text = body.get("text")
    if not isinstance(text, str) or not text.strip():
        api_error(400, "Provide text to speak.")
    if len(text) > 2500:
        api_error(400, "Text must be 2,500 characters or fewer.")
    try:
        return {"audio_base64": speak_text(text.strip())}
    except Exception as error:
        api_error(500, f"Could not generate speech: {error}")


@app.post("/entry")
async def save_entry(handle: str = Form(...), file: UploadFile = File(...)) -> dict[str, Any]:
    normalized = storage.sanitize_handle(handle)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_AUDIO_EXTENSIONS:
        api_error(400, "Upload a WebM, WAV, or MP3 audio file.")
    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(prefix="delta-entry-", suffix=suffix, delete=False) as temporary_file:
            temporary_path = Path(temporary_file.name)
            while chunk := await file.read(1024 * 1024):
                temporary_file.write(chunk)
        if temporary_path.stat().st_size == 0:
            api_error(422, "The audio file was empty. Please record again.")
        state = storage.read_state(normalized)
        previous_entry = state["entries"][-1] if state["entries"] else None
        result = run_entry_pipeline(temporary_path, state["profile"], previous_entry)
        entry = {"date": datetime.now(IST).date().isoformat(), **result}
        state["entries"].append(entry)
        pattern: str | None = None
        if len(state["entries"]) >= 3:
            pattern = compute_pattern(state["entries"], state["profile"])
            state["pattern"] = pattern
        storage.write_state(normalized, state)
        return {"entry": entry, "pattern": pattern}
    except HTTPException:
        raise
    except RuntimeError as error:
        api_error(500, str(error))
    finally:
        await file.close()
        if temporary_path and temporary_path.exists():
            temporary_path.unlink()
