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


def test_demo_state_and_audio_route(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "arjun").mkdir()
    (tmp_path / "arjun" / "day1.ogg").write_bytes(b"demo audio")
    storage.write_state("demo", {"profile": answers(), "entries": [{"text": f"day {i}"} for i in range(1, 5)]})
    assert len(client.get("/state", params={"handle": "demo"}).json()["entries"]) == 4
    response = client.get("/demo-audio/1")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("audio/ogg")
    assert client.get("/demo-audio/5").status_code == 404


def test_demo_fixture_loads_without_a_runtime_data_file(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    import json
    fixture = tmp_path / "demo_fixture.json"
    expected = {"profile": answers(), "entries": [{"text": f"day {day}"} for day in range(1, 5)], "pattern": "demo pattern"}
    fixture.write_text(json.dumps(expected), encoding="utf-8")
    monkeypatch.setattr(storage, "DEMO_FIXTURE", fixture)
    assert client.get("/state", params={"handle": "demo"}).json() == expected
    assert not (storage.DATA_DIR / "demo.json").exists()
    storage.write_state("demo", {"profile": answers(), "entries": []})
    assert client.get("/state", params={"handle": "demo"}).json()["entries"] == []


def test_empty_spoken_answer_enables_fallback(client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog):
    from types import SimpleNamespace
    fake = SimpleNamespace(speech_to_text=SimpleNamespace(transcribe=lambda **kwargs: SimpleNamespace(transcript="")))
    monkeypatch.setattr(main.pipeline, "client_from_environment", lambda: fake)
    response = client.post("/transcribe-answer", files={"file": ("answer.webm", b"audio", "audio/webm")})
    assert response.json() == {"text": "", "empty": True}
    assert "typed fallback enabled" in caplog.text


def test_reset_requires_confirmations_and_only_wipes_target_history(client: TestClient):
    profile = answers()
    storage.write_state("maya", {"profile": profile, "entries": [{"text": "A hard day"}], "pattern": "A pattern", "pending_goal_reports": [{"goal": "Walk"}]})
    storage.write_state("other", {"profile": answers(), "entries": [{"text": "Keep this"}]})
    audit_dir = storage.DATA_DIR / "grounding"
    audit_dir.mkdir()
    (audit_dir / "maya.jsonl").write_text("private journal data", encoding="utf-8")
    (audit_dir / "other.jsonl").write_text("keep", encoding="utf-8")
    assert client.post("/reset", json={"handle": "maya", "confirmed_once": True}).status_code == 400
    assert storage.read_state("maya")["entries"]
    response = client.post("/reset", json={"handle": "maya", "confirmed_once": True, "confirmed_twice": True})
    assert response.status_code == 200
    assert response.json() == {"profile": profile, "entries": []}
    assert storage.read_state("maya") == response.json()
    assert not (audit_dir / "maya.jsonl").exists()
    assert storage.read_state("other")["entries"][0]["text"] == "Keep this"
    assert (audit_dir / "other.jsonl").exists()
    assert client.post("/reset", json={"handle": "../other", "confirmed_once": True, "confirmed_twice": True}).status_code == 400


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


def test_latest_past_reflection_can_seed_tomorrows_checklist(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from datetime import date, timedelta
    first_day = date(2026, 12, 27)
    monkeypatch.setattr(main, "today_ist", lambda: first_day)
    mock_pipeline(monkeypatch, ["Earlier reflection"])
    post_entry(client)
    monkeypatch.setattr(main, "today_ist", lambda: first_day + timedelta(days=1))
    goals = [{"text": "A small step", "committed": True}]
    result = client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": goals})
    assert result.status_code == 200
    assert result.json()["entry"]["goal_date"] == "2026-12-28"
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 0, "kept": True}).status_code == 400
    monkeypatch.setattr(main, "today_ist", lambda: first_day + timedelta(days=2))
    assert client.post("/goal-result", json={"handle": "maya", "entry_index": 0, "goal_index": 0, "kept": True}).status_code == 200
    assert client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": goals}).status_code == 400


def test_missed_reason_moves_to_new_entry_and_self_report(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from datetime import date, datetime, timedelta
    day = date(2026, 12, 27)
    monkeypatch.setattr(main, "today_ist", lambda: day)
    mock_pipeline(monkeypatch, ["first", "second"])
    post_entry(client)
    client.post("/goals", json={"handle": "maya", "entry_index": 0, "goals": [{"text": "Walk", "committed": True}]})
    monkeypatch.setattr(main, "today_ist", lambda: day + timedelta(days=1))
    monkeypatch.setattr(main, "now_ist", lambda: datetime(2026, 12, 28, 12, tzinfo=main.IST))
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


def test_language_guard():
    assert main.translation_language("hi-IN", "आज मैं gym गया") == "hi-IN"
    assert main.translation_language("ta-IN", "aaj main gym gaya tha aur bahut accha tha") == "hi-IN"
    assert main.translation_language("ta-IN", "आज मैं जिम गया") is None
    assert main.translation_language("ta-IN", "I went to the gym") is None
    assert main.translation_language("te-IN", "నేను జిమ్ వెళ్ళాను") == "te-IN"
    assert main.translation_language("zz-IN", "आज मैं जिम गया") is None


def test_journal_edit_deadline_and_reasons(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from datetime import date, datetime
    monkeypatch.setattr(main, "today_ist", lambda: date(2026, 12, 27))
    mock_pipeline(monkeypatch, ["entry"])
    post_entry(client)
    state = storage.read_state("maya")
    state["entries"][0]["goal_reports"] = [{"goal": "Walk", "kept": False, "reason": "Rain"}]
    storage.write_state("maya", state)
    payload = {"handle": "maya", "entry_index": 0, "self_rating": 8, "wished_day": "More rest", "missed_reasons": ["Too tired"]}
    monkeypatch.setattr(main, "now_ist", lambda: datetime(2026, 12, 28, 1, 59, 59, tzinfo=main.IST))
    response = client.post("/self-report", json=payload)
    assert response.status_code == 200
    assert response.json()["entry"]["goal_reports"][0]["reason"] == "Too tired"
    monkeypatch.setattr(main, "now_ist", lambda: datetime(2026, 12, 28, 2, 0, tzinfo=main.IST))
    assert client.post("/self-report", json=payload).status_code == 403
