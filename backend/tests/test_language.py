"""Phase 6 localization: Sinhala numerals, mixed speech, fillers, translations and local evidence."""
import json
import sys
import types
from decimal import Decimal

import httpx
import pytest
from fastapi.testclient import TestClient

from backend import validate_language
from backend.app import claims, lang, main, search, speech
from backend.tests.test_release import CLAIM, POLITICAL, edited


@pytest.mark.parametrize("text,value", [
    ("පහ", "5"), ("විසිපහක්", "25"), ("දෙදහස් විසිහතර", "2024"), ("එකසිය විස්ස", "120"),
    ("හතර දශම පහ", "4.5"), ("දහසය", "16"), ("පනස් දහසක්", "50000"), ("තුන්සිය පනස් පහ", "355"),
    ("එක්දහස් නවසිය අනූව", "1990"), ("දොළොස් දහසක්", "12000"), ("රුපියල් දහස් පහක්", "5000"),
    ("෨෦", "20"), ("නවයයි", "9"),
])
def test_sinhala_numbers(text, value):
    found = lang.numbers(text)
    assert [format(f["value"], "f") for f in found][-1:] == [value]


@pytest.mark.parametrize("text", ["නව නීතිය", "සිය ජීවිතය", "අපි නම කිව්වා", "දහස් ගණනක්", "මේ එක හොඳයි"])
def test_ordinary_words_stay_words(text):
    assert lang.normalize(text)[0] == text


def test_normalize_keeps_original_offsets():
    text = "වියදම රුපියල් මිලියන සියයක් සිට මිලියන අසූවක් දක්වා අඩු වුණා. ඒ සියයට හතළිහක අඩුවීමක්."
    result = claims.check(text)
    assert len(result) == 1 and result[0]["result"] == "conflict"
    assert result[0]["before"] == "රුපියල් මිලියන සියයක්" and result[0]["stated"] == "සියයට හතළිහක"
    assert "20%" in result[0]["explanation"]
    figures = claims.figures("ලක්ෂ පහක් සිට ලක්ෂ දහයක් දක්වා")
    assert [f.value for f in figures] == [Decimal(500000), Decimal(1000000)]


def test_scripts_and_syllables():
    assert lang.script("මම software engineer කෙනෙක්") == "mixed"
    assert lang.script("costs fell") == "en" and lang.script("වියදම අඩු වුණා") == "si"
    assert lang.script("செலவு குறைந்தது") == "ta" and lang.script("2024") == ""
    assert lang.syllables("අම්මා") == 2 and lang.syllables("ශ්‍රී ලංකාව") == 4
    mix = lang.mix([dict(text="මම software engineer කෙනෙක්", words=[])])
    assert mix["switches"] == 2 and mix["sinhala_share"] == 0.5


def words(*items, gap=0.1):
    out, t = [], 0.0
    for item in items:
        text, p = item if isinstance(item, tuple) else (item, 0.95)
        out.append(dict(text=text, start_sec=t, end_sec=t + 0.3, probability=p))
        t += 0.3 + gap
    return out


def test_review_flags_low_confidence_meaning_words():
    seg = dict(start_sec=0, end_sec=5, text="We paid 45 million, not 50 විසිපහක්",
               words=words("We", "paid", ("45", 0.3), "million,", ("not", 0.4), ("50", 0.9), "විසිපහක්"))
    flags = lang.flags([seg])
    kinds = [(f["kind"], f["text"]) for f in flags]
    assert ("numeral", "45") in kinds and ("negation", "not") in kinds
    assert ("numeral", "50") not in kinds
    assert any(f["kind"] == "number_word" and f["value"] == "25" and f["start_sec"] == seg["words"][-1]["start_sec"] for f in flags)


def test_sinhala_speech_measures():
    seg = dict(start_sec=0, end_sec=8, text="", words=words(
        "අපි", "වැඩේ", "කළා", "ඉතින්", "අපි", "ඉවර", "කළා", "මේ", "වැඩේ", gap=0.1))
    seg["words"][3]["start_sec"] += 0.4  # a pause sets ඉතින් apart, so it counts as a filler
    for w in seg["words"][4:]:
        w["start_sec"] += 0.8
        w["end_sec"] += 0.8
    out = speech.measure([seg], 10, "auto", [])
    assert out["language"] == "si" and out["validated"]["fillers"] is False
    assert out["syllables"] > 0 and out["syllables_per_min"]
    assert [f["text"] for f in out["fillers"]] == ["ඉතින්"]
    assert all(f["language"] == "si" for f in out["fillers"])


def test_mixed_language_uses_per_segment_detection(monkeypatch, tmp_path):
    calls = {}

    class Model:
        def __init__(self, *a, **k):
            pass

        def transcribe(self, path, **kwargs):
            calls.update(kwargs)
            word = types.SimpleNamespace(word=" software", start=0.1, end=0.5, probability=0.42)
            part = types.SimpleNamespace(start=0, end=1, text="software", words=[word])
            return iter([part]), None

    monkeypatch.setitem(sys.modules, "faster_whisper", types.SimpleNamespace(WhisperModel=Model))
    monkeypatch.setattr(speech, "available", lambda: True)
    monkeypatch.setattr(speech, "run", lambda *a, **k: None)
    cancel = types.SimpleNamespace(is_set=lambda: False)
    segments, _ = speech.transcribe(tmp_path / "input", cancel, "mixed", 5)
    assert calls["language"] is None and calls["multilingual"] is True
    assert segments[0]["words"][0]["probability"] == 0.42 and segments[0]["words"][0]["language"] == "en"
    speech.transcribe(tmp_path / "input", cancel, "si", 5)
    assert calls["language"] == "si" and calls["multilingual"] is False
    seen = []
    speech.transcribe(tmp_path / "input", cancel, "en", 5, seen.append)
    assert [x["text"] for x in seen] == ["software"]


def test_partial_segments_list_hard_fillers_only():
    seg = dict(start_sec=1.0, end_sec=3.0, text="Um, I like it.", words=[
        dict(text=" Um,", start_sec=1.0), dict(text=" I", start_sec=1.4),
        dict(text=" like", start_sec=1.6), dict(text=" it.", start_sec=1.9)])
    assert speech.partial(seg) == dict(start_sec=1.0, end_sec=3.0, text="Um, I like it.",
                                       fillers=[dict(text="Um", start_sec=1.0)])


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    monkeypatch.setattr(search, "recent", search.deque())
    with TestClient(main.app) as c:
        yield c


def test_local_search_and_source_language(client, monkeypatch):
    sent = []

    async def send(self, url, **kwargs):
        sent.append(kwargs["json"])
        page = "මහ බැංකුව වාර්තා කළ පරිදි 2024 දී වියදම රුපියල් මිලියන 80 දක්වා අඩු විය. " * 3
        return httpx.Response(200, request=httpx.Request("POST", url), json=dict(results=[
            dict(url="https://www.cbsl.gov.lk/report", title="Report", content="", raw_content=page)]))

    monkeypatch.setenv("TAVILY_API_KEY", "test-key")
    monkeypatch.setattr(httpx.AsyncClient, "post", send)
    rows = client.post("/api/search", json=dict(query="වියදම මිලියන 80", consent=True, local=True)).json()
    assert sent[0]["country"] == "sri lanka" and sent[0]["topic"] == "general"
    assert rows[0]["language"] == "si" and rows[0]["local"] is True
    client.post("/api/search", json=dict(query="annual cost", consent=True))
    assert "country" not in sent[1]


def test_query_variants_are_local(client, monkeypatch):
    async def fail(*a, **k):
        raise AssertionError("variants must not call the network")
    monkeypatch.setattr(httpx.AsyncClient, "post", fail)
    out = client.post("/api/search/variants", json=dict(query="ලක්ෂ විසිපහක වියදම")).json()["variants"]
    assert {"query": "ලක්ෂ 25 වියදම", "note": "Numbers written as digits"} in out
    assert any("2.5 million" in v["query"] for v in out)
    assert any("100 million" in v["query"] and "40%" in v["query"] for v in client.post("/api/search/variants",
               json=dict(query="මිලියන සියයක් සියයට හතළිහක")).json()["variants"])


def test_upload_accepts_mixed_and_reply_language(client):
    bad = client.post("/api/jobs", data=dict(mode="practice", consent=True, language="ta"),
                      files={"file": ("a.mp4", b"x", "video/mp4")})
    assert bad.status_code == 422
    health = client.get("/api/health").json()
    assert health["phase"] >= 6 and "mixed" in health["languages"]
    assert health["validation"]["si"]["fillers"] is False


def test_translations_sit_beside_the_original(client):
    translated = edited(POLITICAL, ["claims", 0, "translation"],
                        dict(text="Costs fell.", language="en", by="user", reviewed=True))
    r = client.post("/api/reports/validate", json=translated)
    assert r.status_code == 200, r.text
    assert r.json()["claims"][0]["quote"] == CLAIM["quote"]
    for bad in (dict(text="x", language="ta", by="user", reviewed=True),
                dict(text="x", language="en", by="google", reviewed=True), dict(text="", language="en", by="user", reviewed=True)):
        assert client.post("/api/reports/validate",
                           json=edited(POLITICAL, ["claims", 0, "translation"], bad)).status_code == 422


def note(**extra):
    return {**dict(kind="speaklens-language-validation", version=1, language="si",
                reviewer=dict(native_sinhala=True, native_english=False), duration_sec=120,
                transcript_checked=True,
                segments=[dict(start_sec=0, end_sec=4, recognized="අපි වැඩේ කළා", reference="අපි වැඩේ කළා"),
                          dict(start_sec=4, end_sec=8, recognized="ඉතිං අපි ගියා", reference="ඉතින් අපි ගියා")],
                fillers=[dict(text="ඉතින්", label="filler"), dict(text="මේ", label="not_filler"),
                         dict(text="අ", label="filler"), dict(text="අර", label=None)],
                missed_fillers=[dict(time_sec=3, text="අම්")],
                numbers=[dict(text="විසිපහ", parsed="25", correct=True), dict(text="එක", parsed="1", correct=False)],
                flags=[dict(kind="numeral", text="45", verdict="misheard"), dict(kind="negation", text="නෑ", verdict="correct")]),
            **extra}


def test_validation_summary(tmp_path):
    (tmp_path / "a.json").write_text(json.dumps(note()), encoding="utf-8")
    (tmp_path / "b.json").write_text(json.dumps(note(reviewer=dict(native_sinhala=False))), encoding="utf-8")
    (tmp_path / "c.json").write_text("{", encoding="utf-8")
    notes, skipped = validate_language.load([tmp_path])
    assert len(notes) == 1 and {name for name, _ in skipped} == {"b.json", "c.json"}
    r = validate_language.summarize(notes)["si"]
    assert r["word_error_rate"] == round(1 / 6, 3) and 0 < r["character_error_rate"] < 0.1
    assert r["filler_precision"] == round(2 / 3, 3) and r["filler_recall"] == round(2 / 3, 3)
    assert r["number_accuracy"] == 0.5 and r["flag_precision"] == 0.5
    verdict = validate_language.judge({"si": r}, json.loads(validate_language.THRESHOLDS.read_text(encoding="utf-8")))
    assert verdict["si"]["enough_data"] is False and set(verdict["si"]["checks"].values()) == {None}
    out = tmp_path / "out.md"
    assert validate_language.main([str(tmp_path / "a.json"), "--markdown", str(out)]) == 0
    assert "Not enough reviewed data" in out.read_text(encoding="utf-8")
