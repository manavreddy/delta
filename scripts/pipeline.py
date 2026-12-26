"""Run Delta's Sarvam reflection pipeline against one local audio recording.

Usage: uv run python scripts/pipeline.py path/to/entry.webm
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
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
    return transcript.strip()


def reflection(
    client: SarvamAI,
    text: str,
    profile: dict[str, str] | None = None,
    previous_entry: dict[str, Any] | str | None = None,
) -> dict[str, str]:
    prompt = {
        "profile": profile if profile is not None else SAMPLE_PROFILE,
        "previous_entry": previous_entry if previous_entry is not None else SAMPLE_PREVIOUS_ENTRY,
        "today_entry": text,
        "instructions": (
            "Return JSON only, with exactly better, slipped, tomorrow. Each value is "
            "one short sentence. Personalize only from the supplied profile and entries; "
            "do not invent facts."
        ),
    }
    response = client.chat.completions_v2(
        model="sarvam-105b",
        messages=[{"role": "user", "content": json.dumps(prompt)}],
        temperature=0.2,
    )
    content = response.choices[0].message.content
    try:
        result = json.loads(content)
    except json.JSONDecodeError as exc:
        raise InvalidReflectionError("Sarvam 105B returned invalid JSON.") from exc
    expected = {"better", "slipped", "tomorrow"}
    if set(result) != expected or not all(isinstance(result[key], str) for key in expected):
        raise InvalidReflectionError("Sarvam 105B returned an invalid reflection shape.")
    return result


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
                "instructions": "Compared with the previous entry, how did today go?",
                "criteria": {
                    "better": "Today shows clearer or stronger progress toward the user's goals.",
                    "same": "The two days show substantially similar progress.",
                    "worse": "Today shows less progress or more avoidance than the previous day.",
                },
            }
        },
    )
    answer = response.answers["comparison"]
    return {"verdict": answer.choice, "score": answer.probabilities[answer.choice]}


def pattern(client: SarvamAI, entries: list[dict[str, Any]], profile: dict[str, str]) -> str:
    """Return one evidence-based pattern sentence across recent Delta entries."""
    prompt = {
        "profile": profile,
        "entries": entries[-5:],
        "instructions": (
            "Return exactly one short sentence describing a repeated pattern in these entries. "
            "Use only supplied facts; if there is no clear pattern, say 'No clear pattern yet.'"
        ),
    }
    response = client.chat.completions_v2(
        model="sarvam-105b",
        messages=[{"role": "user", "content": json.dumps(prompt)}],
        temperature=0.2,
    )
    sentence = response.choices[0].message.content.strip()
    if not sentence:
        raise RuntimeError("Sarvam 105B returned an empty pattern.")
    return sentence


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
