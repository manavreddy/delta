import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main
import storage
from scripts.pipeline import THEME_CACHE_VERSION, classify_themes, normalize_theme_name


class FakeChat:
    def __init__(self, result):
        self.result = result
        self.calls = []

    def completions_v2(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(self.result)))])


def test_classifier_receives_context_and_validates_short_names():
    chat = FakeChat({"themes": [{"name": "chai", "direction": "hurting"}, {"name": "gym", "direction": "helping"}, {"name": "gym", "direction": "helping"}]})
    client = SimpleNamespace(chat=chat)
    entry = {"text": "Gym made me feel good, but five cups of chai was too much.", "better": "Gym helped", "slipped": "Too much chai", "tomorrow": "Sleep", "goal_reports": [{"goal": "apply", "kept": False, "reason": "No replies"}]}
    assert classify_themes(client, entry) == [{"name": "chai", "direction": "hurting"}, {"name": "gym", "direction": "helping"}]
    prompt = json.loads(chat.calls[0]["messages"][0]["content"])
    assert prompt["transcript"] == entry["text"]
    assert prompt["missed_goals"][0]["reason"] == "No replies"
    assert len(chat.calls) == 1
    chat.result = {"themes": [{"name": "more than two words", "direction": "helping"}]}
    with pytest.raises(RuntimeError, match="invalid theme"):
        classify_themes(client, entry)


def test_theme_synonyms_and_punctuation_are_normalized():
    assert normalize_theme_name("  TEA! ") == "chai"
    assert normalize_theme_name("चाय") == "chai"
    assert normalize_theme_name("Mobile.") == "phone"
    assert normalize_theme_name("LeetCode") == "dsa"
    assert normalize_theme_name("played cricket") == "cricket"
    assert normalize_theme_name("phone stuck") == "phone"
    assert normalize_theme_name(" Family time ") == "family time"


def test_theme_can_come_from_transcript_even_when_absent_from_reflection():
    chat = FakeChat({"themes": [{"name": " Rain! ", "direction": "helping"}]})
    entry = {"text": "The rain made me happy.", "better": "Today felt good.", "slipped": "Nothing slipped", "tomorrow": "Rest", "verdict": "better"}
    assert classify_themes(SimpleNamespace(chat=chat), entry) == [{"name": "rain", "direction": "helping"}]


def test_classifications_are_cached_per_entry(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path / "data")
    storage.write_state("maya", {"profile": {}, "entries": [{"text": "Too much chai"}, {"text": "Gym helped"}]})
    chat = FakeChat({"themes": [{"name": "chai", "direction": "hurting"}]})
    monkeypatch.setattr(main.pipeline, "client_from_environment", lambda: SimpleNamespace(chat=chat))
    with TestClient(main.app) as client:
        response = client.post("/classify-themes", json={"handle": "maya"})
        assert response.status_code == 200
        assert len(chat.calls) == 2
        assert client.post("/classify-themes", json={"handle": "maya"}).status_code == 200
        assert len(chat.calls) == 2
    assert storage.read_state("maya")["entries"][0]["themes"] == [{"name": "chai", "direction": "hurting"}]
    assert storage.read_state("maya")["entries"][0]["theme_version"] == THEME_CACHE_VERSION


def test_old_fixed_list_cache_is_rebuilt_once(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path / "data")
    storage.write_state("maya", {"profile": {}, "entries": [{"text": "Rain helped", "themes": [{"name": "gym", "direction": "hurting"}]}]})
    chat = FakeChat({"themes": [{"name": "rain", "direction": "helping"}]})
    monkeypatch.setattr(main.pipeline, "client_from_environment", lambda: SimpleNamespace(chat=chat))
    with TestClient(main.app) as client:
        assert client.post("/classify-themes", json={"handle": "maya"}).status_code == 200
        assert client.post("/classify-themes", json={"handle": "maya"}).status_code == 200
    assert len(chat.calls) == 1
    assert storage.read_state("maya")["entries"][0]["themes"] == [{"name": "rain", "direction": "helping"}]
