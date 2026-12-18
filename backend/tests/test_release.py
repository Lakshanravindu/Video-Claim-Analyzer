"""Phase 5 release checks: question coverage, speaker quotes, report contract and tier isolation."""
import copy
import json
import subprocess
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from backend import gen_types
from backend.app import coaching, coverage, main, quotes


@pytest.mark.parametrize("question,points", [
    ("How much will it cost and when will it start?", ["How much will it cost?", "When will it start?"]),
    ("Why did you leave? What did you learn, and how would you apply it?",
     ["Why did you leave?", "What did you learn?", "How would you apply it?"]),
    ("Tell me about salt and pepper sales.", ["Tell me about salt and pepper sales."]),
    ("වියදම කොපමණද සහ කවදා පටන් ගන්නවාද?", ["වියදම කොපමණද?", "කවදා පටන් ගන්නවාද?"]),
    ("", []),
])
def test_compound_questions(question, points):
    assert coverage.split(question) == points


@pytest.mark.parametrize("text,flag", [
    ("They say I am afraid of the committee.", "attributed"),
    ("If I were scared, I would resign.", "hypothetical"),
    ("I am not afraid of anyone.", "negated"),
    ("I was afraid last year when the letters arrived.", "past_reference"),
    ("ගිය අවුරුද්දේ මට බය හිතුණා.", "past_reference"),
])
def test_feelings_never_become_present_state(text, flag):
    [row] = quotes.candidates([(0, text)])
    assert row["flags"][flag] and row["checks"]
    assert set(row) == {"index", "original", "cue", "flags", "checks", "note"}
    assert "present internal state" in row["note"]


def test_quote_candidates_need_first_person_and_feeling():
    assert quotes.candidates([(0, "The budget rose by 4%."), (1, "Voters are worried about prices.")]) == []
    [row] = quotes.candidates([(2, "I feel pressure from the ministry.")])
    assert not any(row["flags"].values()) and row["index"] == 2


SPAN = dict(start_sec=1, end_sec=2)


def base(**extra):
    return dict(schema_version="1.1", measurement_version="0.4", generated_at="2026-12-18T00:00:00Z",
                duration_sec=10, tier="free", answer_points=[], cross_checks=[], visual_checks=[],
                skipped_checks=[], languages=["en"], transcript=[dict(**SPAN, speaker=None, original="I tested it.",
                reviewed="I tested it.", words=[dict(**SPAN, text="tested", language="en", approximate=False)])],
                transcript_omitted=False, warnings=[], quality=[], changes=[], methodology=[], limitations=[],
                metrics=[dict(start_sec=0, end_sec=10, metric="pace_wpm", value=120, unit="words/min",
                              baseline=None, coverage=1, warnings=[])], **extra)


EVIDENCE = dict(title="Report", publisher="example.org", url="https://example.org/r", published=None,
                retrieved_at="2026-12-18", locator="chars 1-80", preview="80 million", language="en",
                stance="supports", limitations=[])
CLAIM = dict(id="C1", occurrences=[SPAN], quote="Costs fell.", context="", proposition="Costs fell",
             as_of=None, jurisdiction=None, status="checked", verdict="supported", explanation="Matches.",
             sources=[EVIDENCE], evidence_strength="medium", strength_reason="One source", calculations=[])
PRACTICE = base(mode="practice", coaching=None, question="What did you do?", star_checklist=["Action"])
POLITICAL = base(mode="political", claims=[CLAIM], comparisons=[], speaker_quotes=[
    dict(**SPAN, speaker="Speaker", original="I was afraid.", language="en", context="", event_time=None, confirmed=True)])


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    with TestClient(main.app) as c:
        yield c


def edited(report, path, value):
    data = copy.deepcopy(report)
    target = data
    for key in path[:-1]:
        target = target[key]
    if value is KeyError:
        del target[path[-1]]
    else:
        target[path[-1]] = value
    return data


def test_report_round_trip(client):
    for report in (PRACTICE, POLITICAL):
        r = client.post("/api/reports/validate", json=report)
        assert r.status_code == 200, r.text
        again = client.post("/api/reports/validate", json=r.json())
        assert again.json() == r.json()


@pytest.mark.parametrize("report,path,value,message", [
    (PRACTICE, ["schema_version"], "1.0", "Unsupported report version"),
    (PRACTICE, ["private_notes"], "felt nervous", "unexpected field"),
    (PRACTICE, ["token"], "secret", "unexpected field"),
    (PRACTICE, ["transcript", 0, "words", 0, "landmarks"], [1, 2], "unexpected field"),
    (PRACTICE, ["metrics", 0, "end_sec"], 30, "after the 10.0 s recording"),
    (PRACTICE, ["metrics", 0, "coverage"], 1.5, "coverage"),
    (POLITICAL, ["claims", 0, "sources"], [], "cited source"),
    (POLITICAL, ["claims", 0, "status"], "pending", "Only checked claims"),
    (POLITICAL, ["claims", 0, "sources", 0, "url"], "javascript:alert(1)", "https"),
    (POLITICAL, ["speaker_quotes", 0, "confirmed"], False, "confirmed"),
    (PRACTICE, ["answer_points"], [dict(question="Q", point="Q", evidence=[], coverage="answered", explanation="")], "cite"),
])
def test_report_rejections(client, report, path, value, message):
    r = client.post("/api/reports/validate", json=edited(report, path, value))
    assert r.status_code == 422 and message in r.json()["detail"], r.text


def test_generated_types_are_current():
    assert gen_types.TARGET.read_text(encoding="utf-8") == gen_types.generate()


def clip(path):
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=160x120:r=5", "-f", "lavfi",
                    "-i", "sine=frequency=220", "-t", "3", "-c:v", "mpeg4", "-c:a", "aac", str(path)], check=True)
    return path.read_bytes()


def finish(client, response):
    job = response.json()
    url, headers = "/api/jobs/" + job["job_id"], {"Authorization": "Bearer " + job["token"]}
    for _ in range(1200):  # up to 60 s on a cold start (MediaPipe and FFmpeg load)
        if client.get(url, headers=headers).json()["status"] != "processing":
            break
        time.sleep(.05)
    return url, headers


@pytest.fixture
def outgoing(monkeypatch):
    calls = []
    async def record(self, url, **kwargs):
        calls.append((url, kwargs.get("json")))
        raise AssertionError("No outgoing request expected: " + url)
    monkeypatch.setattr(httpx.AsyncClient, "post", record)
    return calls


def test_free_tier_makes_no_openai_calls(client, tmp_path, outgoing):
    payload = clip(tmp_path / "a.mp4")
    assert client.post("/api/jobs", data=dict(mode="practice", consent=True, tier="advanced"),
                       files={"file": ("a.mp4", payload)}).status_code == 422
    for mode in ("practice", "political"):
        url, h = finish(client, client.post("/api/jobs", data=dict(mode=mode, consent=True, tier="free",
                        question="How much and when?"), files={"file": ("a.mp4", payload)}))
        result = client.get(url + "/results", headers=h).json()
        assert result["delivery"]["measurement_version"]
        assert client.post("/api/questions/split", json={"question": "How much and when?"}).status_code == 200
        if mode == "practice":
            assert client.post(url + "/estimate", headers=h, json=dict(limit_cents=10,
                segments=[dict(index=0, text="x")])).status_code in (403, 404)
        else:
            passages = dict(passages=[dict(index=0, text="I was afraid. Costs fell from 10 to 8, a 20% cut.")])
            assert client.post(url + "/quotes", headers=h, json=passages).json()["candidates"]
            assert client.post(url + "/numbers", headers=h, json=passages).json()["checks"]
            assert client.post(url + "/facts/extract/estimate", headers=h, json=dict(limit_cents=10,
                context={}, turns=[dict(index=0, role="speaker", text="x")])).status_code == 403
        client.delete(url, headers=h)
    assert client.post("/api/reports/validate", json=PRACTICE).status_code == 200
    assert outgoing == []


def test_standard_sends_no_media_or_measurements():
    result = dict(mode="practice", tier="standard", question="What did you do?", profile={"language": "en"},
                  duration_sec=10, segments=[dict(start_sec=0, end_sec=4, text="I tested it.")],
                  quiet_intervals=[dict(start_sec=4, end_sec=5)], peak_db=-3,
                  delivery={"voice": {"pitch_median_hz": 180}, "face": {"camera_facing_fraction": .4}})
    body = coaching.Review(segments=[dict(index=0, text="I tested it.")], limit_cents=10,
                           points=["What did you do?"])
    request, _, _ = coaching.payload(result, body)
    sent = json.loads(request["input"])
    assert set(sent) == {"question", "question_points", "profile", "preset", "excerpts"}
    assert request["tools"] == [] and request["store"] is False
    text = json.dumps(request)
    for leak in ("delivery", "pitch_median", "camera_facing", "quiet_intervals", "peak_db", "base64"):
        assert leak not in text


@pytest.mark.parametrize("report", [PRACTICE, POLITICAL])
def test_profile_validation_and_boundaries(client, report):
    snapshot = dict(mode=report["mode"], generated_at=report["generated_at"], version="0.4",
                    language="en", duration=10, pace=120, camera=None, pauses_min=1,
                    score=None, basis="Timing only", scope="Whole clip", rated_weight=0)
    profile = dict(speaker="", snapshot=snapshot, observations=[], review=[], strengths=[],
                   moments=[dict(**SPAN, label="Pause", detail="Replay")], movements=[], earlier=[])
    data = dict(report, profile=profile)
    url = "/api/reports/validate"
    # Older reports without AI scores stay valid; the scores default to empty.
    assert client.post(url, json=data).json()["profile"] == dict(profile, snapshot=dict(snapshot, ai_overall=None, ai_categories=None))
    scored = dict(snapshot, ai_overall=71, ai_categories=dict(eye_contact=60, body_language=None, voice=82, content=70))
    assert client.post(url, json=edited(data, ["profile", "snapshot"], scored)).json()["profile"]["snapshot"] == scored
    for path, value in [(["snapshot", "duration"], 12), (["snapshot", "ai_overall"], 101),
                        (["snapshot", "ai_categories"], dict(eye_contact=60, body_language=None, voice=82, content=70, mood=1)), (["moments", 0, "end_sec"], 11),
                        (["snapshot", "camera"], 2), (["earlier"], [snapshot]*6),
                        (["snapshot", "version"], "other"), (["earlier"], [dict(snapshot, transcript="x")])]:
        assert client.post(url, json=edited(data, ["profile", *path], value)).status_code >= 400
