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


def test_commit_and_next_day_results(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from datetime import date, timedelta

    today = date(2026, 12, 27)
    monkeypatch.setattr(main, "today_ist", lambda: today)
    mock_pipeline(monkeypatch, ["A day"])
    post_entry(client)
    goals = [{"text": "Send the email", "committed": True}, {"text": "Go for a walk", "committed": True}, {"text": "Read", "committed": False}]
    saved = client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": goals})
    assert saved.status_code == 200
    assert saved.json()["entry"]["committed_goal"] == "Send the email"
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 0, "kept": True}).status_code == 400
    monkeypatch.setattr(main, "today_ist", lambda: today + timedelta(days=1))
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 2, "kept": True}).status_code == 400
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 0, "kept": True}).status_code == 200
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 1, "kept": False}).status_code == 200
    restored = TestClient(main.app).get("/state", params={"handle": "maya"}).json()["entries"][0]
    assert [goal["kept"] for goal in restored["goals"]] == [True, False, None]
    assert client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": goals}).status_code == 400


def test_goal_limits_and_uncommitted_suggestion(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    mock_pipeline(monkeypatch, ["A day"])
    post_entry(client)
    assert client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": [{"text": "", "committed": True}]}).status_code == 400
    assert client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": [{"text": "x", "committed": False}] * 4}).status_code == 400
    result = client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": [{"text": "Maybe tomorrow", "committed": False}]})
    assert result.json()["entry"]["committed_goal"] is None


def test_missed_reason_moves_to_new_entry_and_self_report(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from datetime import date, timedelta
    day = date(2026, 12, 27)
    monkeypatch.setattr(main, "today_ist", lambda: day)
    mock_pipeline(monkeypatch, ["first", "second"])
    post_entry(client)
    client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": [{"text": "Walk", "committed": True}]})
    monkeypatch.setattr(main, "today_ist", lambda: day + timedelta(days=1))
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 0, "kept": False, "reason": "Rain"}).status_code == 200
    entry = post_entry(client).json()["entry"]
    assert entry["goal_reports"][0]["goal"] == "Walk"
    assert entry["goal_reports"][0]["reason"] == "Rain"
    assert entry["goal_reports"][0]["kept"] is False
    report = client.post("/self-report", json={"handle": "maya", "entry_index": 1, "self_rating": 7, "wished_day": "More rest"})
    assert report.json()["entry"]["self_rating"] == 7
    assert client.get("/state", params={"handle": "maya"}).json()["entries"][1]["wished_day"] == "More rest"
    assert client.post("/self-report", json={"handle": "maya", "entry_index": 1, "self_rating": 11}).status_code == 400


def test_profile_update_and_translation_cache(client: TestClient):
    from types import SimpleNamespace
    original = answers()
    client.post("/profile", json={"handle": "maya", "answers": original})
    updated = {**original, "good_day": "rest", "wake_time": ""}
    assert client.post("/profile", json={"handle": "maya", "answers": updated}).status_code == 200
    assert client.get("/state", params={"handle": "maya"}).json()["profile"] == updated
    reflection = {"better": "Walk", "slipped": "Late", "tomorrow": "Rest"}
    fake = SimpleNamespace(text=SimpleNamespace(translate=lambda **kwargs: SimpleNamespace(translated_text="తెలుగు " + kwargs["input"])))
    assert main.translate_entry(fake, "en-IN", reflection) == {}
    translated = main.translate_entry(fake, "te-IN", reflection)
    assert translated["labels"]["What came in the way?"].startswith("తెలుగు")
    assert translated["reflection"]["better"] == "తెలుగు Walk"
