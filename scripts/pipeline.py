"""Run Delta's Sarvam reflection pipeline against one local audio recording.

Usage: uv run python scripts/pipeline.py path/to/entry.webm
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
import time
import unicodedata
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from sarvamai import SarvamAI

SAMPLE_PROFILE = {
    "working_on": "finishing a portfolio project",
    "good_day": "two focused hours and an evening walk",
    "putting_off": "sending job applications",
    "wake_time": "7:00 AM",
}
SAMPLE_PREVIOUS_ENTRY = "Yesterday I planned my portfolio pages but kept delaying applications."


class InvalidReflectionError(RuntimeError):
    """Sarvam 105B did not produce Delta's required reflection JSON."""


THEME_CACHE_VERSION = 2
THEME_SYNONYMS = {
    "tea": "chai", "chai": "chai", "चाय": "chai",
    "phone": "phone", "mobile": "phone", "scrolling": "phone",
    "apps": "applications", "application": "applications", "applications": "applications", "apply": "applications", "applied": "applications",
    "gym": "gym", "workout": "gym", "workouts": "gym",
    "dsa": "dsa", "coding": "dsa", "leetcode": "dsa",
    "cricket": "cricket",
}


def normalize_theme_name(name: str) -> str:
    value = unicodedata.normalize("NFC", name).lower().strip()
    value = " ".join("".join(c for c in value if not unicodedata.category(c).startswith("P")).split())
    if len(value.split()) > 2:
        raise ValueError("theme name must contain one or two words")
    value = THEME_SYNONYMS.get(value, value)
    if " " in value:
        matches = {THEME_SYNONYMS[word] for word in value.split() if word in THEME_SYNONYMS}
        if len(matches) == 1:
            value = matches.pop()
    if len(value) > 40 or not re.fullmatch(r"[a-z]+(?: [a-z]+)?", value):
        raise ValueError("theme name must contain one or two English words")
    return value


def classify_themes(client: SarvamAI, entry: dict[str, Any]) -> list[dict[str, str]]:
    """Classify a whole entry once; validate and normalize short theme names."""
    missed = [
        {"goal": report.get("goal", ""), "reason": report.get("reason", "")}
        for report in entry.get("goal_reports", []) if report.get("kept") is False
    ]
    prompt = {
        "transcript": entry.get("text", ""),
        "better": entry.get("better", ""),
        "slipped": entry.get("slipped", ""),
        "tomorrow": entry.get("tomorrow", ""),
        "verdict": entry.get("verdict"),
        "missed_goals": missed,
        "instructions": (
            'Return JSON only: {"themes":[{"name":"...","direction":"helping|hurting"}]}. '
            'Choose each name from the transcript’s own words; use one or two words, in lowercase English. '
            'Translate a transcript word into English if needed. Do not use a fixed list of names. '
            'Judge the entire transcript in context, including Hindi and code-mixed speech. '
            'Helping means the theme appears in better, or is positively described in a transcript whose verdict is better. '
            'Hurting means it appears in slipped, a missed-goal reason, or is described negatively in the transcript. '
            'A missed goal name without a reason is context, not by itself evidence of a hurting theme. '
            'Mention alone is not positive: drinking excessive chai or wasting time on a phone is hurting. '
            'Do not infer that a future plan happened today. Omit neutral or unclear themes. '
            'For mixed evidence about a theme in the same entry return its more consequential direction. '
            'Do not add explanation or properties outside the specified JSON.'
        ),
    }
    response = client.chat.completions_v2(model="sarvam-105b", messages=[{"role": "user", "content": json.dumps(prompt, ensure_ascii=False)}], temperature=0.2)
    try:
        payload = json.loads(response.choices[0].message.content)
        if not isinstance(payload, dict) or set(payload) != {"themes"} or not isinstance(payload["themes"], list):
            raise ValueError("invalid theme response")
        decisions: dict[str, str] = {}
        for item in payload["themes"]:
            if not isinstance(item, dict) or set(item) != {"name", "direction"} or not isinstance(item["name"], str) or not isinstance(item["direction"], str):
                raise ValueError("invalid theme item")
            name, direction = normalize_theme_name(item["name"]), item["direction"].strip().lower()
            if direction not in {"helping", "hurting"}:
                raise ValueError("unsupported direction")
            if name not in decisions or direction == "hurting":
                decisions[name] = direction
        return [{"name": name, "direction": direction} for name, direction in sorted(decisions.items())]
    except (ValueError, TypeError, AttributeError, KeyError, IndexError) as exc:
        raise RuntimeError("Theme classifier returned invalid JSON or an invalid theme.") from exc


def normalize_quote(value: str) -> str:
    return " ".join("".join(c for c in value.lower() if not unicodedata.category(c).startswith("P")).split())


def quote_in_text(quote: str, text: str) -> bool:
    normalized = normalize_quote(quote)
    return bool(normalized) and normalized in normalize_quote(text)


class GroundedReflection(dict):
    def __init__(self, values: dict[str, str], quotes: dict[str, str]):
        super().__init__(values)
        self.quotes = quotes


class Transcript(str):
    def __new__(cls, text: str, language_code: str):
        instance = super().__new__(cls, text)
        instance.language_code = language_code
        return instance


def client_from_environment() -> SarvamAI:
    load_dotenv()
    key = os.getenv("SARVAM_API_KEY")
    if not key:
        raise RuntimeError("SARVAM_API_KEY is missing. Add it to .env and retry.")
    return SarvamAI(api_subscription_key=key)


def transcribe(client: SarvamAI, audio_path: Path) -> str:
    """Transcribe through Batch because Delta permits a 60-second recording.

    Saaras REST accepts only audio up to 30 seconds. File size cannot reliably tell
    duration, so this pipeline always chooses the documented long-audio route.
    """
    return transcribe_batch(client, audio_path)


def transcribe_batch(client: SarvamAI, audio_path: Path) -> str:
    """Use the documented create/upload/start/wait/download Batch API lifecycle."""
    job = client.speech_to_text_job.create_job(model="saaras:v4", mode="transcribe")
    job.upload_files(file_paths=[str(audio_path)])
    job.start()
    job.wait_until_complete(poll_interval=2, timeout=120)
    results = job.get_file_results()
    if not results["successful"]:
        raise RuntimeError(f"Saaras batch transcription failed: {results['failed']}")
    with tempfile.TemporaryDirectory(prefix="delta-stt-") as output_dir:
        job.download_outputs(output_dir=output_dir)
        output_files = list(Path(output_dir).glob("*.json"))
        if not output_files:
            raise RuntimeError("Saaras batch job completed without a JSON transcript.")
        payload = json.loads(output_files[0].read_text(encoding="utf-8"))
    transcript = payload.get("transcript")
    if not isinstance(transcript, str) or not transcript.strip():
        raise RuntimeError("Saaras batch output did not contain a transcript.")
    return Transcript(transcript.strip(), payload.get("language_code") or "unknown")


def transcribe_long(client: SarvamAI, audio_path: Path) -> str:
    """Run a Dictate job, removing its inputs and result after completion."""
    with audio_path.open("rb") as audio:
        created = client.dictate.jobs.create(file=audio, language_code="auto", model="dictate-v1")
    while True:
        time.sleep(5)
        job = client.dictate.jobs.get(job_id=created.job_id)
        if job.job_state in ("Completed", "Failed"):
            break
    try:
        if job.job_state == "Failed":
            raise RuntimeError("Dictate could not transcribe the recording.")
        return Transcript(job.result.text or "", getattr(job.result, "language_code", None) or "unknown")
    finally:
        client.dictate.jobs.delete(job_id=created.job_id)


def reflection(
    client: SarvamAI,
    text: str,
    profile: dict[str, str] | None = None,
    previous_entry: dict[str, Any] | str | None = None,
) -> dict[str, str]:
    prompt = {
        "Background: Do not copy, quote or paraphrase these lines. Use them only to understand the user's goals.": profile if profile is not None else SAMPLE_PROFILE,
        "previous_entry": previous_entry.get("text", "") if isinstance(previous_entry, dict) else (previous_entry if previous_entry is not None else ""),
        "previous_wished_day_context_for_slipped_only": previous_entry.get("wished_day", "") if isinstance(previous_entry, dict) else "",
        "today_entry": text,
        "instructions": (
            'Return JSON with exactly better, slipped, tomorrow, each an object {"text":"...","quote":"..."}. '
            "For every field provide an exact nonempty quote from today_entry supporting the text. "
            "Today's transcript is the ONLY source of facts for every field. Every claim must be traceable to a phrase in today_entry. "
            "Never invent names, numbers, times or events. Use previous_entry only to compare, never as evidence of today's events. "
            "The previous wished day is an aspiration, not an event; use it only to contextualize slipped, never as evidence something happened. "
            "Write the text values in English, but copy each quote verbatim in the original language. "
            "better: in second person, under 15 words, one concrete thing actually done today that is better than yesterday. "
            "If none is clearly better, return 'nothing clearly better today'. "
            "slipped: one concrete thing that slipped today; if none return 'nothing slipped today'. "
            "tomorrow: under 15 words, one concrete change the user said or implied. "
            "Consider valued family, friends and rest alongside work, study and gym. A routine described as always normal is not better unless it is something the user had put off. "
            "Do not reward mindless scrolling or an activity described as empty or forced."
        ),
    }
    fallbacks = {"better": "nothing clearly better today", "slipped": "nothing slipped today", "tomorrow": "no concrete change identified"}
    failures = []
    result = {}
    for attempt in range(2):
        if failures:
            prompt["previous_failure"] = "; ".join(failures)
        response = client.chat.completions_v2(model="sarvam-105b", messages=[{"role": "user", "content": json.dumps(prompt, ensure_ascii=False)}], temperature=0.2)
        try:
            result = json.loads(response.choices[0].message.content)
        except (ValueError, TypeError):
            result = {}
        failures = []
        for key, fallback in fallbacks.items():
            item = result.get(key) if isinstance(result, dict) else None
            if not isinstance(item, dict) or not isinstance(item.get("text"), str) or not isinstance(item.get("quote"), str):
                failures.append(f"{key} is missing text or quote")
            elif item["text"].strip() == fallback and not item["quote"].strip():
                continue
            elif not item["text"].strip() or not quote_in_text(item["quote"], text):
                failures.append(f"{key}: your quote {item['quote']!r} is not in the transcript")
        if not failures:
            break
    values, quotes = {}, {}
    for key, fallback in fallbacks.items():
        item = result.get(key) if isinstance(result, dict) else None
        if isinstance(item, dict) and isinstance(item.get("text"), str) and item["text"].strip() and isinstance(item.get("quote"), str) and quote_in_text(item["quote"], text):
            values[key], quotes[key] = item["text"].strip(), item["quote"]
        else:
            values[key], quotes[key] = fallback, ""
    return GroundedReflection(values, quotes)


def verdict(
    client: SarvamAI, text: str, previous_entry: dict[str, Any] | str | None = None
) -> dict[str, Any]:
    response = client.decisions.create(
        model="sarvam-prism",
        state={
            "previous_entry": previous_entry if previous_entry is not None else SAMPLE_PREVIOUS_ENTRY,
            "today_entry": text,
        },
        questions={
            "comparison": {
                "type": "choice",
                "instructions": "Compare the days against the user's own normal and stated values. Meaningful family, friends or rest can make a day better, not just work, study or gym. Do not reward mindless scrolling or activities described as empty or forced. Routine alone is not improvement unless it overcomes prior avoidance.",
                "criteria": {
                    "better": "Today is meaningfully better in an area the user values, including social connection or rest.",
                    "same": "The days are substantially similar relative to the user's normal and values.",
                    "worse": "Today is meaningfully worse relative to the user's normal and values, including avoidance or mindless scrolling.",
                },
            }
        },
    )
    answer = response.answers["comparison"]
    return {"verdict": answer.choice, "score": answer.probabilities[answer.choice]}


def pattern(entries: list[dict[str, Any]]) -> str:
    """Count explicit theme mentions in entry text, never model-generated claims."""
    themes = (
        r"\b(?:chai|tea)\b|चाय",
        r"\bgym\b|జిమ్|जिम",
        r"\bdsa\b|डी\s*एस\s*ए|डीएससी",
        r"\bapplications?\b|एप्लीकेशन(?:्स)?|अप्लाई",
        r"\bcricket\b|क्रिकेट",
        r"\b(?:code|coding|coded)\b|కోడింగ్|कोडिंग",
        r"\b(?:sleep|slept|sleeping)\b|స్లీప్|सो(?:ना|या|ई|ने)|जगा",
        r"\b(?:phone|scrolling)\b|ఫోన్|फोन",
        r"\b(?:walk|walking|walked)\b|వాక్",
        r"\b(?:family|parents)\b|కుటుంబం",
        r"\b(?:friend|friends)\b|స్నేహితులు",
        r"\b(?:work|working|worked)\b|పని",
    )
    recent = entries[-5:]
    best_count, best_word = 0, ""
    for theme in themes:
        mentions = [re.search(theme, str(entry.get("text", "")), re.IGNORECASE) for entry in recent]
        count = sum(match is not None for match in mentions)
        if count > best_count:
            best_count = count
            best_word = next(match.group(0) for match in mentions if match is not None)
    if best_count < 2:
        return "not enough entries yet"
    return f"You mention {best_word} in {best_count} of {len(recent)} entries."


def run_chain(
    audio_path: Path,
    profile: dict[str, str],
    previous_entry: dict[str, Any] | str | None,
) -> dict[str, Any]:
    """Run Delta's transcription, reflection, and comparison chain once."""
    client = client_from_environment()
    transcript = transcribe(client, audio_path)
    return {
        "text": transcript,
        "reflection": reflection(client, transcript, profile, previous_entry),
        "comparison": verdict(client, transcript, previous_entry),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Delta's audio-to-reflection pipeline.")
    parser.add_argument("audio", type=Path, help="An audio recording to transcribe")
    parser.add_argument("--profile-json", help="JSON onboarding profile (defaults to the sample profile)")
    parser.add_argument("--working-on", help="Profile value: what the user is working on")
    parser.add_argument("--good-day", help="Profile value: what a good day looks like")
    parser.add_argument("--putting-off", help="Profile value: what the user is putting off")
    parser.add_argument("--wake-time", help="Profile value: usual wake time")
    parser.add_argument("--previous-entry", help="Text or JSON of the prior entry to compare")
    parser.add_argument("--output", type=Path, help="Optional JSON file to save the raw response")
    args = parser.parse_args()
    if not args.audio.is_file():
        parser.error(f"Audio file not found: {args.audio}")

    try:
        profile = json.loads(args.profile_json) if args.profile_json else SAMPLE_PROFILE
        previous_entry = json.loads(args.previous_entry) if args.previous_entry and args.previous_entry.lstrip().startswith("{") else args.previous_entry
    except json.JSONDecodeError as error:
        parser.error(f"Invalid JSON input: {error.msg}")
    if not isinstance(profile, dict) or not all(isinstance(value, str) for value in profile.values()):
        parser.error("Profile must be a JSON object with string values.")
    profile_overrides = {
        "working_on": args.working_on,
        "good_day": args.good_day,
        "putting_off": args.putting_off,
        "wake_time": args.wake_time,
    }
    if any(value is not None for value in profile_overrides.values()):
        profile = {key: value or "" for key, value in profile_overrides.items()}
    output = run_chain(args.audio, profile, previous_entry)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as error:
        print(f"Error: {error}", file=sys.stderr)
        raise SystemExit(1)
