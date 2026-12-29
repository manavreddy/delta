# Delta

Speak for up to 60 seconds about your day. Delta transcribes it and returns one
thing that improved, one thing that slipped, and one small change for tomorrow.

## Setup

1. Install [uv](https://docs.astral.sh/uv/).
2. Create `.env` with `SARVAM_API_KEY=...`.
3. Run `uv sync`.

## Run the standalone pipeline

Record an audio file and run:

```powershell
uv run python scripts/pipeline.py path/to/entry.webm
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
Open the URL printed by Vite (usually http://localhost:5173). The dashboard
opens after onboarding; use **Open today's journal** to record an entry and
manage tomorrow's goals. Server-side journal data lives in `data/` and is not
committed. **Start again** keeps the handle and profile, but permanently clears
the handle's saved history after two confirmations.

Select **See a demo** on the first screen to load the included Arjun demo and
its four recordings. The bundled example is used when no local `demo` state
exists; personal journal data remains local to `data/`.

## API examples

```powershell
curl http://127.0.0.1:8000/health
curl "http://127.0.0.1:8000/state?handle=maya"
curl -X POST http://127.0.0.1:8000/profile -H "Content-Type: application/json" -d '{"handle":"maya","answers":{"working_on":"Delta","good_day":"deep work","putting_off":"email","wake_time":"7 AM"}}'
curl -X POST http://127.0.0.1:8000/entry -F "handle=maya" -F "file=@day.webm;type=audio/webm"
```

Run backend tests with `uv run pytest`. Run frontend logic tests from `web/`
with `node --test src/*.test.js`, and verify the frontend with `npm run build`.
