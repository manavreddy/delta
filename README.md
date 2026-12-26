# Delta

Speak for up to 60 seconds about your day. Delta transcribes it and returns one
thing that improved, one thing that slipped, and one small change for tomorrow.

## Setup

1. Install [uv](https://docs.astral.sh/uv/).
2. Create `.env` with `SARVAM_API_KEY=...`.
3. Run `uv sync`.

## Run the first pipeline milestone

Record an audio file and run:

```powershell
uv run python scripts/pipeline.py path\\to\\entry.webm
```

The command uses Saaras v4's documented asynchronous Batch API (required because
Delta accepts 60-second recordings), Sarvam 105B for the structured reflection,
and Sarvam Prism for the comparison.

## Planned app command

```powershell
uv run uvicorn main:app --reload
```

The backend and UI will be added after the required pipeline test recordings
have been reviewed.
