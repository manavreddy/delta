from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import main
import storage


@pytest.fixture(autouse=True)
def isolated_data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path / "data")


@pytest.fixture
def client() -> TestClient:
    return TestClient(main.app)


def answers() -> dict[str, str]:
    return {"working_on": "Delta", "good_day": "deep work", "putting_off": "email", "wake_time": "7 AM"}


def mock_pipeline(monkeypatch: pytest.MonkeyPatch, texts: list[str]) -> None:
    def fake_pipeline(_: Path, __: dict[str, str], previous: dict | None) -> dict:
        text = texts.pop(0)
        return {"text": text, "better": "You started sooner.", "slipped": "You delayed email.", "tomorrow": "Open email at 9.", "verdict": "better" if previous else None, "score": 0.82 if previous else None}

    monkeypatch.setattr(main, "run_entry_pipeline", fake_pipeline)
    monkeypatch.setattr(main, "compute_pattern", lambda *_: "You delay email after late starts.")


def post_entry(client: TestClient, handle: str = "maya"):
    return client.post("/entry", data={"handle": handle}, files={"file": ("day.webm", b"audio", "audio/webm")})


def test_new_handle_returns_empty_state(client: TestClient):
    assert client.get("/state", params={"handle": "new-user"}).json() == {"profile": {}, "entries": []}


def test_save_profile_and_fresh_browser_loads_it(client: TestClient):
    assert client.post("/profile", json={"handle": "Maya", "answers": answers()}).json() == {"ok": True}
    response = TestClient(main.app).get("/state", params={"handle": "maya"})
    assert response.status_code == 200
    assert response.json()["profile"] == answers()


def test_entries_get_verdict_and_pattern(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    mock_pipeline(monkeypatch, ["first", "second", "third"])
    client.post("/profile", json={"handle": "maya", "answers": answers()})
    first = post_entry(client).json()
    second = post_entry(client).json()
    third = post_entry(client).json()
    assert first["entry"]["verdict"] is None
    assert second["entry"]["verdict"] == "better"
    assert third["pattern"] == "You delay email after late starts."
    state = client.get("/state", params={"handle": "maya"}).json()
    assert len(state["entries"]) == 3
    assert state["pattern"] == third["pattern"]


def test_bad_handle_is_rejected(client: TestClient):
    response = client.get("/state", params={"handle": "../../escape"})
    assert response.status_code == 400
    assert "error" in response.json()


def test_speak_returns_mocked_bulbul_audio(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(main, "speak_text", lambda text: "d2F2LWF1ZGlv" if text == "Hello" else "")
    response = client.post("/speak", json={"text": "Hello"})
    assert response.status_code == 200
    assert response.json() == {"audio_base64": "d2F2LWF1ZGlv"}
