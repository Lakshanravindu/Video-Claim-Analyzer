import math
import sys
import types

import numpy as np
import pytest

from backend.app import cloud_speech, coaching


def test_phrases_are_cut_at_pauses_and_capped():
    regions = [(0.0, 2.0), (2.2, 5.0), (5.1, 7.0), (7.2, 30.0), (31.0, 32.0)]
    groups = cloud_speech.chunks(regions, 40)
    # 0-7 s is the first phrase; the 22.8 s region is cut evenly into two pieces under 15 s.
    assert groups[0] == [(0.0, 2.0), (2.2, 5.0), (5.1, 7.0)]
    assert all(g[-1][1] - g[0][0] <= cloud_speech.CHUNK_MAX + 1e-9 for g in groups)
    assert groups[-1] == [(31.0, 32.0)]
    covered = [span for g in groups for span in g]
    assert covered[0][0] == 0.0 and covered[-1][1] == 32.0


def test_words_are_timed_over_voiced_spans_with_token_probabilities():
    text = "මම හිතන්නේ ok."
    tokens = [dict(token="මම", logprob=0.0), dict(token=" හ", logprob=math.log(.5)), dict(token="ිතන්නේ", logprob=math.log(.5)),
              dict(token=" ok.", logprob=math.log(.9))]
    words = cloud_speech.words_from(text, tokens, [(10.0, 11.0), (12.0, 13.0)])
    assert [w["text"] for w in words] == [" මම", " හිතන්නේ", " ok."]
    assert [w["probability"] for w in words] == [1.0, .25, .9]
    # Times run over the two voiced seconds and skip the pause between them.
    assert words[0]["start_sec"] == 10.0 and words[-1]["end_sec"] == 13.0
    assert all(not 11.0 < w["start_sec"] < 12.0 for w in words)
    assert words[2]["language"] == "en"


def test_probabilities_are_left_out_when_tokens_do_not_spell_the_text():
    words = cloud_speech.words_from("one two", [dict(token="one", logprob=0.0)], [(0.0, 1.0)])
    assert [w["probability"] for w in words] == [None, None]


def test_transcribe_sends_each_phrase_and_bills_usage(tmp_path, monkeypatch):
    sent = []

    class Response:
        def __init__(self, n):
            self.n = n

        def raise_for_status(self):
            pass

        def json(self):
            return dict(text="Phrase %d. Done." % self.n, logprobs=[], usage=dict(seconds=7))

    class Client:
        def __init__(self, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            pass

        def post(self, url, headers, data, files):
            sent.append(data)
            return Response(len(sent))

    audio = types.SimpleNamespace(decode_audio=lambda *a, **k: np.zeros(16000 * 20, dtype=np.float32))
    vad = types.SimpleNamespace(VadOptions=lambda **k: k,
                                get_speech_timestamps=lambda a, o: [dict(start=0, end=16000 * 7), dict(start=16000 * 8, end=16000 * 15)])
    monkeypatch.setitem(sys.modules, "faster_whisper.audio", audio)
    monkeypatch.setitem(sys.modules, "faster_whisper.vad", vad)
    monkeypatch.setattr(cloud_speech, "run", lambda *a, **k: None)
    monkeypatch.setattr(cloud_speech.httpx, "Client", Client)
    monkeypatch.setenv("OPENAI_API_KEY", "test")
    cancel = types.SimpleNamespace(is_set=lambda: False)
    seen = []
    segments, billed = cloud_speech.transcribe(tmp_path / "input", cancel, "si", 20, seen.append)
    assert len(sent) == 2 and sent[0]["model"] == "gpt-transcribe" and "language" not in sent[0]
    assert billed == 14 and len(segments) == 4 and seen == segments
    assert segments[0]["start_sec"] == 0.0 and segments[-1]["end_sec"] == 15.0
    assert cloud_speech.cost_units(60) == round(.0045 * coaching.UNIT)


@pytest.mark.parametrize("language,ok", [("si", True), ("mixed", True), ("en", False), ("auto", False)])
def test_only_sinhala_or_mixed_speech_can_use_it(language, ok):
    assert cloud_speech.allowed(language) is ok


def test_upload_and_fallback(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from backend.app import main, speech
    from backend.tests.test_release import clip, finish
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    monkeypatch.setenv("OPENAI_API_KEY", "test")
    monkeypatch.setattr(speech, "transcribe", lambda *a, **k: ([dict(start_sec=0, end_sec=1, text="local", words=[])], ""))
    def fail(*a, **k):
        raise RuntimeError("down")
    monkeypatch.setattr(cloud_speech, "transcribe", fail)
    payload = clip(tmp_path / "a.mp4")
    form = dict(mode="political", consent=True, tier="standard", transcript=True, language="si", cloud_transcript=True)
    with TestClient(main.app) as client:
        for bad in (dict(tier="free"), dict(language="en"), dict(mode="practice", question="Why?")):
            assert client.post("/api/jobs", data={**form, **bad}, files={"file": ("a.mp4", payload)}).status_code == 422
        url, h = finish(client, client.post("/api/jobs", data=form, files={"file": ("a.mp4", payload)}))
        result = client.get(url + "/results", headers=h).json()
        assert result["segments"][0]["text"] == "local" and result["transcription"]["source"] == "local"
        assert "OpenAI transcription failed" in result["warning"]
        client.delete(url, headers=h)

        monkeypatch.setattr(cloud_speech, "transcribe", lambda path, cancel, language, duration, share:
                            ([dict(start_sec=0, end_sec=1, text="මම", words=[])], 60))
        url, h = finish(client, client.post("/api/jobs", data=form, files={"file": ("a.mp4", payload)}))
        result = client.get(url + "/results", headers=h).json()
        assert result["segments"][0]["text"] == "මම"
        assert result["transcription"] == dict(source="openai", model="gpt-transcribe", cost_usd=.0045, approximate_word_times=True)
        job = main.jobs[url.rsplit("/", 1)[1]]
        assert job.ledger.spent == cloud_speech.cost_units(60)
        client.delete(url, headers=h)
