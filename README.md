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

## Run the API

```powershell
uv run uvicorn main:app --reload
```

## Run the frontend

In one terminal, run the API with `uv run uvicorn main:app --reload`. In a second
terminal:

```powershell
cd web
npm install
npm run dev
```

Vite serves the frontend and proxies `/api` to the FastAPI server on port 8000.

## API examples

```powershell
curl http://127.0.0.1:8000/health
curl "http://127.0.0.1:8000/state?handle=maya"
curl -X POST http://127.0.0.1:8000/profile -H "Content-Type: application/json" -d '{"handle":"maya","answers":{"working_on":"Delta","good_day":"deep work","putting_off":"email","wake_time":"7 AM"}}'
curl -X POST http://127.0.0.1:8000/entry -F "handle=maya" -F "file=@day.webm;type=audio/webm"
```

Run tests with `uv run pytest`.
