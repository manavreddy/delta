"""FastAPI backend for Delta."""

from __future__ import annotations

import os
import json
import logging
import tempfile
import re
import unicodedata
from threading import Lock
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse

import storage
from scripts import pipeline

load_dotenv()
app = FastAPI(title="Delta")
logger = logging.getLogger("delta")
theme_classification_lock = Lock()
IST = timezone(timedelta(hours=5, minutes=30), name="IST")
ALLOWED_AUDIO_EXTENSIONS = {".webm", ".wav", ".mp3", ".ogg"}
LABELS = {
    "Today": "Today", "Trend": "Trend", "Record": "Record", "Stop": "Stop", "Listening...": "Listening...",
    "Up to 60 seconds": "Up to 60 seconds", "Better than yesterday": "Better than yesterday", "Slipped": "Slipped", "Tomorrow": "Tomorrow",
    "Did you do it?": "Did you do it?", "Yes": "Yes", "No": "No", "What came in the way?": "What came in the way?", "Skip": "Skip",
    "Rate your day from 1 to 10": "Rate your day from 1 to 10", "How would you have liked today to go?": "How would you have liked today to go?",
    "Save": "Save", "Edit my profile": "Edit my profile", "Still the same idea of a good day?": "Still the same idea of a good day?",
    "Tomorrow’s goals": "Tomorrow’s goals", "Commit to this for tomorrow": "Commit to this for tomorrow", "Save goals": "Save goals", "Add a goal": "Add a goal",
    "Not committed": "Not committed", "Last 7 days": "Last 7 days", "Back to today": "Back to today", "Your recent days": "Your recent days",
    "Play reflection": "Play reflection", "Mute": "Mute", "Unmute": "Unmute", "Continue": "Continue", "Finish": "Finish", "Cancel": "Cancel",
    "What are you working on right now?": "What are you working on right now?", "What does a good day look like for you?": "What does a good day look like for you?",
    "What do you keep putting off?": "What do you keep putting off?", "What time do you usually wake up?": "What time do you usually wake up?",
    "Edit a goal, then check it to commit.": "Edit a goal, then check it to commit.", "Recording your minute": "Recording your minute", "First entry": "First entry",
    "better": "better", "same": "same", "worse": "worse", "Better": "Better", "Goal": "Goal",
}

SUPPORTED_LANGUAGES = set("as bn brx doi en gu hi kn ks kok mai ml mni mr ne od pa sa sat sd ta te ur".split())
SCRIPT_LANGUAGES = {
    "DEVANAGARI": {"hi", "mr", "ne", "sa", "kok", "mai", "doi", "brx"},
    "TAMIL": {"ta"}, "TELUGU": {"te"}, "KANNADA": {"kn"},
    "MALAYALAM": {"ml"}, "BENGALI": {"bn", "as", "mni"},
    "GUJARATI": {"gu"}, "GURMUKHI": {"pa"}, "ORIYA": {"od"},
    "ARABIC": {"ur", "ks", "sd"}, "OL CHIKI": {"sat"}, "MEETEI MAYEK": {"mni"},
}
HINGLISH_WORDS = {"hai", "hain", "hoon", "ho", "tha", "thi", "the", "mera", "meri", "mere", "maine", "mujhe", "aaj", "kal", "nahi", "nahin", "kya", "ka", "ki", "ke", "mein", "kar", "kya", "bahut", "raha", "rahi"}


def translation_language(detected: str, transcript: str) -> str | None:
    """Return a safe supported label language, or None when evidence conflicts."""
    code = (detected or "").lower().split("-")[0]
    if code not in SUPPORTED_LANGUAGES:
        return None
    scripts = set()
    for char in transcript:
        if char.isalpha():
            name = unicodedata.name(char, "")
            for script in SCRIPT_LANGUAGES:
                if name.startswith(script + " "):
                    scripts.add(script)
    words = set(re.findall(r"[a-z]+", transcript.lower()))
    if not scripts and len(words & HINGLISH_WORDS) >= 2:
        return "hi-IN"
    if scripts and any(code not in SCRIPT_LANGUAGES[script] for script in scripts):
        return None
    if not scripts:
        return None
    return f"{code}-IN" if code != "en" else None


def translate_entry(client: Any, language: str, reflection: dict[str, str]) -> dict[str, Any]:
    if not language or language == "unknown" or language.lower().startswith("en"):
        return {}
    texts = {**{f"label:{key}": value for key, value in LABELS.items()}, **{f"reflection:{key}": reflection[key] for key in ("better", "slipped", "tomorrow")}}
    def translate(item: tuple[str, str]) -> tuple[str, str]:
        key, value = item
        translated = client.text.translate(input=value, source_language_code="en-IN", target_language_code=language, model="sarvam-translate:v1")
        return key, translated.translated_text
    with ThreadPoolExecutor(max_workers=4) as executor:
        translated = dict(executor.map(translate, texts.items()))
    return {"language_code": language, "labels": {key: translated[f"label:{key}"] for key in LABELS}, "reflection": {key: translated[f"reflection:{key}"] for key in ("better", "slipped", "tomorrow")}}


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


def today_ist() -> date:
    return datetime.now(IST).date()


def now_ist() -> datetime:
    return datetime.now(IST)


def journal_editable(entry: dict[str, Any]) -> bool:
    try:
        entry_date = date.fromisoformat(entry["date"])
    except (KeyError, ValueError, TypeError):
        return False
    current = now_ist()
    start = datetime.combine(entry_date, datetime.min.time(), IST)
    return start <= current < start + timedelta(days=1, hours=2)


def get_entry_for_update(body: dict[str, Any]) -> tuple[str, dict[str, Any], dict[str, Any]]:
    handle, index = body.get("handle"), body.get("entry_index")
    if not isinstance(handle, str) or type(index) is not int:
        api_error(400, "Provide a handle and entry index.")
    normalized = storage.sanitize_handle(handle)
    state = storage.read_state(normalized)
    if index < 0 or index >= len(state["entries"]):
        api_error(404, "Entry not found.")
    return normalized, state, state["entries"][index]


@app.post("/goals")
def save_goals(body: dict[str, Any]) -> dict[str, Any]:
    handle, state, entry = get_entry_for_update(body)
    today = today_ist().isoformat()
    goal_date = entry.get("goal_date", entry.get("date"))
    # A past reflection without a checklist may seed a new plan today. Never
    # overwrite a past checklist or its recorded results.
    can_start_from_past = entry is state["entries"][-1] and not entry.get("goals") and entry.get("date", "") <= today
    if goal_date != today and not can_start_from_past:
        api_error(400, "Goals can only be changed on the day of the entry.")
    goals = body.get("goals")
    if not isinstance(goals, list) or not 1 <= len(goals) <= 3:
        api_error(400, "Provide one to three goals.")
    cleaned = []
    for goal in goals:
        if not isinstance(goal, dict) or not isinstance(goal.get("text"), str) or type(goal.get("committed")) is not bool:
            api_error(400, "Each goal needs text and a commitment checkbox.")
        text = goal["text"].strip()
        if len(text) > 500 or (goal["committed"] and not text):
            api_error(400, "Committed goals need text of at most 500 characters.")
        cleaned.append({"text": text, "committed": goal["committed"], "kept": None})
    entry["goals"] = cleaned
    entry["goal_date"] = today
    entry["committed_goal"] = cleaned[0]["text"] if cleaned[0]["committed"] else None
    storage.write_state(handle, state)
    return {"entry": entry}


@app.post("/goal-result")
def save_goal_result(body: dict[str, Any]) -> dict[str, Any]:
    handle, state, entry = get_entry_for_update(body)
    if entry.get("goal_date", entry.get("date")) != (today_ist() - timedelta(days=1)).isoformat():
        api_error(400, "Goals can be marked only on the following day.")
    goal_index, kept = body.get("goal_index"), body.get("kept")
    goals = entry.get("goals", [])
    if type(goal_index) is not int or not isinstance(goals, list) or goal_index < 0 or goal_index >= len(goals):
        api_error(400, "Goal not found.")
    if type(kept) is not bool or not goals[goal_index].get("committed"):
        api_error(400, "Only a committed goal can be marked yes or no.")
    reason = body.get("reason", "")
    if not isinstance(reason, str) or len(reason) > 2000:
        api_error(400, "Reason must be text of at most 2,000 characters.")
    goals[goal_index]["kept"] = kept
    report = {"goal": goals[goal_index]["text"], "kept": kept, "reason": "" if kept else reason.strip(), "source_entry_index": body["entry_index"], "goal_index": goal_index}
    current = next((item for item in reversed(state["entries"]) if item.get("date") == today_ist().isoformat()), None)
    reports = current.setdefault("goal_reports", []) if current is not None else state.setdefault("pending_goal_reports", [])
    previous_report = next((item for item in reports if (item.get("source_entry_index"), item.get("goal_index")) == (body["entry_index"], goal_index)), None)
    reports[:] = [item for item in reports if (item.get("source_entry_index"), item.get("goal_index")) != (body["entry_index"], goal_index)]
    reports.append(report)
    if current is not None and previous_report != report:
        current.pop("themes", None)
    storage.write_state(handle, state)
    return {"entry": entry}


@app.post("/self-report")
def save_self_report(body: dict[str, Any]) -> dict[str, Any]:
    handle, state, entry = get_entry_for_update(body)
    if not journal_editable(entry):
        api_error(403, "This journal is locked after 2:00 AM IST the next day.")
    rating, wish = body.get("self_rating"), body.get("wished_day", "")
    if type(rating) is not int or not 1 <= rating <= 10 or not isinstance(wish, str) or len(wish) > 2000:
        api_error(400, "Provide a rating from 1 to 10 and an optional wished day.")
    reasons = body.get("missed_reasons")
    if reasons is not None:
        reports = entry.get("goal_reports", [])
        if not isinstance(reasons, list) or len(reasons) != len(reports):
            api_error(400, "Invalid missed-goal reasons.")
        for report, reason in zip(reports, reasons):
            if not isinstance(reason, str) or len(reason) > 2000 or (report.get("kept") is not False and reason):
                api_error(400, "Invalid missed-goal reason.")
        for report, reason in zip(reports, reasons):
            if report.get("kept") is False:
                if report.get("reason", "") != reason.strip():
                    entry.pop("themes", None)
                report["reason"] = reason.strip()
    entry["self_rating"], entry["wished_day"] = rating, wish.strip()
    storage.write_state(handle, state)
    return {"entry": entry}


def run_entry_pipeline(audio_path: Path, profile: dict[str, str], previous_entry: dict[str, Any] | None, long_entry: bool = False) -> dict[str, Any]:
    """Compose the existing pipeline functions for an API entry request."""
    client = pipeline.client_from_environment()
    transcript = pipeline.transcribe_long(client, audio_path) if long_entry else pipeline.transcribe(client, audio_path)
    language = getattr(transcript, "language_code", "unknown")
    text = transcript.strip()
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
    display_language = translation_language(language, text)
    translations = translate_entry(client, display_language, reflection) if display_language else {}
    return {"text": text, **reflection, **comparison, "language_code": language, "display_language_code": display_language, "translations": translations, "_quotes": getattr(reflection, "quotes", {})}


def compute_pattern(entries: list[dict[str, Any]], profile: dict[str, str]) -> str:
    return pipeline.pattern(entries)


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


@app.get("/demo-audio/{day}")
def demo_audio(day: int) -> FileResponse:
    if day not in (1, 2, 3, 4):
        api_error(404, "Demo recording not found.")
    path = Path("arjun") / f"day{day}.ogg"
    if not path.is_file():
        api_error(404, "Demo recording not found.")
    return FileResponse(path, media_type="audio/ogg")


@app.post("/transcribe-answer")
async def transcribe_answer(file: UploadFile = File(...)) -> dict[str, Any]:
    """Transcribe a short spoken answer without keeping the recording."""
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_AUDIO_EXTENSIONS:
        api_error(400, "Unsupported audio format.")
    try:
        audio = await file.read(10_000_001)
        if not audio or len(audio) > 10_000_000:
            api_error(400, "Record an answer up to 30 seconds long.")
        import io
        stream = io.BytesIO(audio)
        stream.name = file.filename
        response = pipeline.client_from_environment().speech_to_text.transcribe(
            file=stream,
            model="saaras:v4", mode="transcribe",
        )
        text = (response.transcript or "").strip()
        if not text:
            logger.warning("Voice answer was empty; typed fallback enabled.")
        return {"text": text, "empty": not bool(text)}
    finally:
        await file.close()


@app.get("/state")
def get_state(handle: str) -> dict[str, Any]:
    return storage.read_state(handle)


@app.post("/classify-themes")
def classify_entry_themes(body: dict[str, Any]) -> dict[str, Any]:
    handle = body.get("handle")
    if not isinstance(handle, str):
        api_error(400, "Provide a handle.")
    normalized = storage.sanitize_handle(handle)
    with theme_classification_lock:
        state = storage.read_state(normalized)
        for index, entry in enumerate(state["entries"]):
            if entry.get("theme_version") == pipeline.THEME_CACHE_VERSION and isinstance(entry.get("themes"), list):
                continue
            original = json.dumps(entry, ensure_ascii=False, sort_keys=True)
            try:
                themes = pipeline.classify_themes(pipeline.client_from_environment(), entry)
            except Exception:
                api_error(502, "Could not classify entry themes. Please try again.")
            # Re-read before writing to avoid replacing updates made during the model call.
            state = storage.read_state(normalized)
            if index >= len(state["entries"]) or json.dumps(state["entries"][index], ensure_ascii=False, sort_keys=True) != original:
                api_error(409, "The entry changed while its themes were being classified. Please retry.")
            state["entries"][index]["themes"] = themes
            state["entries"][index]["theme_version"] = pipeline.THEME_CACHE_VERSION
            storage.write_state(normalized, state)
        return state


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


@app.post("/reset")
def reset_history(body: dict[str, Any]) -> dict[str, Any]:
    handle = body.get("handle")
    if not isinstance(handle, str):
        api_error(400, "Provide a handle.")
    normalized = storage.sanitize_handle(handle)
    if body.get("confirmed_once") is not True or body.get("confirmed_twice") is not True:
        api_error(400, "Both confirmations are required to clear history.")
    if not (storage.DATA_DIR / f"{normalized}.json").is_file():
        api_error(404, "Handle not found.")
    state = storage.read_state(normalized)
    # The grounding audit also contains journal text, so remove only this
    # handle's audit along with the history; leave the profile and others intact.
    audit_path = storage.DATA_DIR / "grounding" / f"{normalized}.jsonl"
    try:
        audit_path.unlink(missing_ok=True)
        reset_state = {"profile": state["profile"], "entries": []}
        storage.write_state(normalized, reset_state)
    except (OSError, RuntimeError):
        api_error(500, "Could not clear all history. Please try again.")
    return reset_state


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
async def save_entry(handle: str = Form(...), file: UploadFile = File(...), long_entry: bool = Form(False)) -> dict[str, Any]:
    normalized = storage.sanitize_handle(handle)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_AUDIO_EXTENSIONS:
        api_error(400, "Upload a WebM, WAV, MP3, or OGG audio file.")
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
        result = run_entry_pipeline(temporary_path, state["profile"], previous_entry, long_entry=True) if long_entry else run_entry_pipeline(temporary_path, state["profile"], previous_entry)
        quotes = result.pop("_quotes", {})
        entry = {"date": today_ist().isoformat(), **result, "committed_goal": None, "self_rating": None, "wished_day": "", "goal_reports": state.pop("pending_goal_reports", [])}
        state["entries"].append(entry)
        pattern: str | None = None
        if len(state["entries"]) >= 3:
            pattern = compute_pattern(state["entries"], state["profile"])
            state["pattern"] = pattern
        storage.write_state(normalized, state)
        audit_dir = storage.DATA_DIR / "grounding"
        audit_dir.mkdir(parents=True, exist_ok=True)
        audit_path = audit_dir / f"{normalized}.jsonl"
        with audit_path.open("a", encoding="utf-8") as audit:
            audit.write(json.dumps({"text": entry["text"], "quotes": quotes}, ensure_ascii=False) + "\n")
        return {"entry": entry, "pattern": pattern}
    except HTTPException:
        raise
    except RuntimeError as error:
        api_error(500, str(error))
    finally:
        await file.close()
        if temporary_path and temporary_path.exists():
            temporary_path.unlink()
