import json
from types import SimpleNamespace

from scripts.pipeline import pattern, reflection


def test_fabricated_quotes_retry_then_fallback():
    class FakeChat:
        calls = []

        def completions_v2(self, **kwargs):
            self.calls.append(kwargs)
            payload = {key: {"text": "Invented", "quote": "I climbed Everest"} for key in ("better", "slipped", "tomorrow")}
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))])

    chat = FakeChat()
    result = reflection(SimpleNamespace(chat=chat), "I went for a walk.", {}, None)
    assert len(chat.calls) == 2
    assert "not in the transcript" in chat.calls[1]["messages"][0]["content"]
    assert result == {"better": "nothing clearly better today", "slipped": "nothing slipped today", "tomorrow": "no concrete change identified"}
    assert all(not quote for quote in result.quotes.values())


def test_pattern_counts_theme_once_per_entry_across_languages():
    entries = [{"text": "Gym was hard; gym again tomorrow."}, {"text": "జిమ్కి వెళ్ళా"}, {"text": "జిమ్ వెళ్ళినా"}]
    assert pattern(entries) == "You mention Gym in 3 of 3 entries."


def test_pattern_without_shared_theme():
    assert pattern([{"text": "gym"}, {"text": "sleep"}, {"text": "phone"}]) == "not enough entries yet"


def test_hindi_tea_mentions_count_once_per_entry():
    entries = [{"text": "चाय चाय"}, {"text": "चाय पी"}, {"text": "चाय थी"}, {"text": "चाय सिर्फ दो कप"}]
    assert pattern(entries) == "You mention चाय in 4 of 4 entries."


def test_long_dictation_deletes_completed_job(tmp_path, monkeypatch):
    from scripts import pipeline
    audio = tmp_path / "long.ogg"
    audio.write_bytes(b"audio")
    calls = []
    jobs = SimpleNamespace(
        create=lambda **kwargs: SimpleNamespace(job_id="job"),
        get=lambda **kwargs: SimpleNamespace(job_state="Completed", result=SimpleNamespace(text="Hello", language_code="en-IN")),
        delete=lambda **kwargs: calls.append(kwargs["job_id"]),
    )
    monkeypatch.setattr(pipeline.time, "sleep", lambda _: None)
    transcript = pipeline.transcribe_long(SimpleNamespace(dictate=SimpleNamespace(jobs=jobs)), audio)
    assert transcript == "Hello"
    assert transcript.language_code == "en-IN"
    assert calls == ["job"]
