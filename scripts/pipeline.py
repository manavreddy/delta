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


def reflection(client: SarvamAI, text: str) -> dict[str, str]:
    prompt = {
        "profile": SAMPLE_PROFILE,
        "previous_entry": SAMPLE_PREVIOUS_ENTRY,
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
        raise RuntimeError(f"Sarvam 105B returned non-JSON content: {content}") from exc
    expected = {"better", "slipped", "tomorrow"}
    if set(result) != expected or not all(isinstance(result[key], str) for key in expected):
        raise RuntimeError(f"Sarvam 105B returned an invalid reflection shape: {result}")
    return result


def verdict(client: SarvamAI, text: str) -> dict[str, Any]:
    response = client.decisions.create(
        model="sarvam-prism",
        state={"previous_entry": SAMPLE_PREVIOUS_ENTRY, "today_entry": text},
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


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Delta's audio-to-reflection pipeline.")
    parser.add_argument("audio", type=Path, help="An audio recording to transcribe")
    args = parser.parse_args()
    if not args.audio.is_file():
        parser.error(f"Audio file not found: {args.audio}")

    client = client_from_environment()
    transcript = transcribe(client, args.audio)
    output = {"text": transcript, "reflection": reflection(client, transcript), "comparison": verdict(client, transcript)}
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as error:
        print(f"Error: {error}", file=sys.stderr)
        raise SystemExit(1)
