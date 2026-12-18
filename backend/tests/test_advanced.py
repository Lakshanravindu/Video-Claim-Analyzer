"""Phase 8: limited media reads, reviewer-approved corrections, visual comparisons and cost controls."""
import base64
import io
import json
import wave

import cv2
import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.app import advanced, coaching, main

SEGMENTS = [dict(start_sec=0, end_sec=4, text="Welcome everyone."),
            dict(start_sec=4, end_sec=9, text="Inflation fell to 45 percent this year."),
            dict(start_sec=9, end_sec=20, text="Private remark later.")]


def jpeg(width=320, height=180):
    ok, data = cv2.imencode(".jpg", np.full((height, width, 3), 200, np.uint8))
    return "data:image/jpeg;base64," + base64.b64encode(data.tobytes()).decode()


def wav(seconds, rate=16000, channels=1):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(channels); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b"\0\0" * int(seconds * rate) * channels)
    return "data:audio/wav;base64," + base64.b64encode(out.getvalue()).decode()


def make(tier, mode="political"):
    return main.Job(status="done", result=dict(mode=mode, tier=tier, duration_sec=60, question="Q?",
                                               profile={}, segments=[dict(s) for s in SEGMENTS],
                                               language_review=dict(flags=[dict(start_sec=5, end_sec=5.6, text="45",
                                                                                kind="number", probability=.4)])))


@pytest.fixture
def studio(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    monkeypatch.setenv("OPENAI_API_KEY", "mock-only")
    monkeypatch.setattr(coaching, "MAX_CENTS", 30)
    with TestClient(main.app) as client:
        def use(tier, mode="political"):
            job = make(tier, mode)
            if tier == "advanced":
                job.ledger.max_calls = main.advanced_calls()
            main.jobs["t"] = job
            client.headers["Authorization"] = "Bearer " + job.token
            return job
        yield client, use
        main.jobs.clear()


@pytest.fixture
def fake(monkeypatch):
    calls, replies = [], []
    async def send(self, url, **kwargs):
        calls.append(kwargs["json"])
        body = replies.pop(0)
        return httpx.Response(200, request=httpx.Request("POST", url), json=dict(
            status="completed", usage=dict(input_tokens=2000, output_tokens=300,
                                           input_tokens_details=dict(cached_tokens=0, cache_write_tokens=0)),
            output=[dict(type="message", content=[dict(type="output_text", text=json.dumps(body))])]))
    monkeypatch.setattr(httpx.AsyncClient, "post", send)
    return calls, replies


def excerpt(**kw):
    body = dict(purpose="transcript", start_sec=4.5, end_sec=6.5, tracks=["audio"], audio=wav(2.0), limit_cents=20)
    body.update(kw)
    return body


def parts(call):
    return [p["type"] for p in call["input"][0]["content"]]


def test_free_and_standard_never_send_media(studio, fake):
    client, use = studio
    for tier in ("free", "standard"):
        use(tier)
        r = client.post("/api/jobs/t/excerpts", json=excerpt())
        assert r.status_code == 403
        assert client.post("/api/jobs/t/corrections", json=dict(id="X1", review="accepted", current="x")).status_code == 403
    assert not fake[0]


@pytest.mark.parametrize("change,message", [
    (dict(end_sec=61), "past the end"),
    (dict(start_sec=0, end_sec=31, audio=wav(31)), "at most"),
    (dict(tracks=["audio"], frames=[dict(t=5, data=jpeg())]), "without picture permission"),
    (dict(tracks=["video"], frames=[dict(t=5, data=jpeg())]), "without audio permission"),
    (dict(tracks=["audio", "video"], frames=[]), "no frames"),
    (dict(tracks=["audio", "video"], frames=[dict(t=7, data=jpeg())]), "outside the approved interval"),
    (dict(tracks=["audio", "video"], frames=[dict(t=5.5, data=jpeg()), dict(t=5, data=jpeg())]), "increasing"),
    (dict(tracks=["audio", "video"], frames=[dict(t=5, data=jpeg(1280, 720))]), "longest side"),
    (dict(tracks=["audio", "video"], frames=[dict(t=5, data="data:image/jpeg;base64," + base64.b64encode(b"GIF89a....").decode())]), "JPEG"),
    (dict(audio=wav(3.0)), "does not match"),
    (dict(audio=wav(2.0, rate=44100)), "16 kHz"),
    (dict(audio=wav(2.0, channels=2)), "mono"),
    (dict(purpose="visual"), "picture track"),
])
def test_out_of_scope_excerpts_are_rejected(studio, fake, change, message):
    client, use = studio
    use("advanced")
    r = client.post("/api/jobs/t/excerpts", json=excerpt(**change))
    assert r.status_code == 422 and message in r.json()["detail"]
    assert not fake[0]


def test_audio_only_read_and_reviewed_corrections(studio, fake):
    client, use = studio
    job = use("advanced")
    calls, replies = fake
    q = client.post("/api/jobs/t/excerpts", json=excerpt()).json()
    assert q["allowed"] and q["media"] == dict(frames=0, audio_sec=2.0)
    assert q["media_tokens_reserved"] == 61 and q["maximum_usd"] > q["estimated_usd"] > 0
    approval = dict(consent=True, quote_id=q["quote_id"], digest=q["digest"], start_sec=4.5, end_sec=6.5, tracks=["audio"])
    # Widening the scope, changing the content or the tracks invalidates the approval.
    for bad in (dict(end_sec=7.5), dict(digest="0" * 64), dict(tracks=["audio", "video"])):
        assert client.post("/api/jobs/t/excerpts/confirm", json={**approval, **bad}).status_code == 409
    q = client.post("/api/jobs/t/excerpts", json=excerpt()).json()
    approval.update(quote_id=q["quote_id"], digest=q["digest"])
    replies.append(dict(proposals=[
        dict(segment=1, original="45", suggested="4.5", reason="The speaker says four point five.",
             clip_start=0.6, clip_end=1.1, source="spoken"),
        dict(segment=2, original="Private", suggested="Public", reason="x", clip_start=0, clip_end=1, source="spoken"),
        dict(segment=1, original="sixty", suggested="60", reason="Not in the text.", clip_start=0, clip_end=1, source="spoken"),
        dict(segment=1, original="this year", suggested="last year", reason="Outside bounds.", clip_start=1.5, clip_end=9, source="spoken"),
    ], skipped=["Crowd noise at the end."]))
    r = client.post("/api/jobs/t/excerpts/confirm", json=approval).json()
    sent = calls[0]
    assert parts(sent).count("input_audio") == 1 and "input_image" not in parts(sent)
    text = json.dumps(sent)
    assert "Private remark" not in text and "Welcome everyone" not in text
    assert '"segment":1' in sent["input"][0]["content"][0]["text"]
    (item,) = r["excerpt-transcript"]["proposals"]
    assert (item["start_sec"], item["end_sec"], item["tracks"], item["review"]) == (5.1, 5.6, ["audio"], "pending")
    assert r["excerpt-transcript"]["rejected"] == 3 and r["excerpt-transcript"]["skipped"] == ["Crowd noise at the end."]
    assert job.result["excerpt_reads"] == [dict(start_sec=4.5, end_sec=6.5, tracks=["audio"], purpose="transcript")]
    # A replayed approval is refused and nothing else is sent.
    assert client.post("/api/jobs/t/excerpts/confirm", json=approval).status_code == 409
    assert len(calls) == 1
    current = SEGMENTS[1]["text"]
    assert client.post("/api/jobs/t/corrections", json=dict(id="nope", review="accepted", current=current)).status_code == 404
    # The original wording must still be present before an accepted change is applied.
    moved = client.post("/api/jobs/t/corrections", json=dict(id=item["id"], review="accepted", current="Edited by hand."))
    assert moved.status_code == 409
    kept = client.post("/api/jobs/t/corrections", json=dict(id=item["id"], review="rejected", current=current)).json()
    assert kept["text"] == current and not kept["invalidates"]
    assert client.post("/api/jobs/t/corrections", json=dict(id=item["id"], review="accepted", current=current)).status_code == 409


def test_accepted_correction_changes_text_and_invalidates(studio, fake):
    client, use = studio
    use("advanced")
    calls, replies = fake
    q = client.post("/api/jobs/t/excerpts", json=excerpt()).json()
    replies.append(dict(proposals=[dict(segment=1, original="45", suggested="4.5", reason="Decimal heard.",
                                        clip_start=0.5, clip_end=1, source="spoken")], skipped=[]))
    r = client.post("/api/jobs/t/excerpts/confirm", json=dict(consent=True, quote_id=q["quote_id"], digest=q["digest"],
                                                              start_sec=4.5, end_sec=6.5, tracks=["audio"])).json()
    item = r["excerpt-transcript"]["proposals"][0]
    done = client.post("/api/jobs/t/corrections", json=dict(id=item["id"], review="accepted", current=SEGMENTS[1]["text"])).json()
    assert done["text"] == "Inflation fell to 4.5 percent this year." and done["invalidates"]
    assert done["item"]["review"] == "accepted"


def test_visual_read_returns_proposals_for_confirmation(studio, fake):
    client, use = studio
    use("advanced")
    calls, replies = fake
    frames = [dict(t=10.0, data=jpeg()), dict(t=10.5, data=jpeg())]
    body = dict(purpose="visual", start_sec=10, end_sec=11, tracks=["video"], frames=frames,
                claim="Unemployment halved, a 50% reduction.", limit_cents=20)
    q = client.post("/api/jobs/t/excerpts", json=body).json()
    assert q["allowed"] and q["media"] == dict(frames=2, audio_sec=0) and q["media_tokens_reserved"] == 2000
    approval = dict(consent=True, quote_id=q["quote_id"], digest=q["digest"], start_sec=10, end_sec=11, tracks=["video"])
    replies.append(dict(readable=True, frame_offset=0.5, kind="chart", title="Unemployment rate", labels=["2023", "2024"],
                        values=["8%", "6%"], units="%", period="2023–2024", source_attribution="Statistics office", issues=[]))
    r = client.post("/api/jobs/t/excerpts/confirm", json=approval).json()
    reading = r["excerpt-visual"]
    assert reading["frame_sec"] == 10.5 and reading["values"] == ["8%", "6%"] and reading["confirmed"] is False
    assert parts(calls[0]).count("input_image") == 2 and "input_audio" not in parts(calls[0])
    # An offset that matches no submitted frame is not accepted.
    q = client.post("/api/jobs/t/excerpts", json={**body, "claim": "Another wording."}).json()
    replies.append(dict(readable=True, frame_offset=3.0, kind="chart", title="", labels=[], values=[], units="",
                        period="", source_attribution="", issues=[]))
    bad = client.post("/api/jobs/t/excerpts/confirm", json={**approval, "quote_id": q["quote_id"], "digest": q["digest"]}).json()
    assert "excerpt-visual" not in bad and bad["error"]


def test_cost_controls_bound_media_reads(studio, fake):
    client, use = studio
    job = use("advanced")
    calls, replies = fake
    # Twelve frames and 30 seconds of sound reserve far more than one cent.
    frames = [dict(t=i * 2.0, data=jpeg()) for i in range(12)]
    big = excerpt(start_sec=0, end_sec=24, tracks=["audio", "video"], frames=frames, audio=wav(24), limit_cents=1)
    q = client.post("/api/jobs/t/excerpts", json=big).json()
    assert not q["allowed"] and q["media_tokens_reserved"] == 12 * 1000 + 721
    assert client.post("/api/jobs/t/excerpts/confirm", json=dict(consent=True, quote_id=q["quote_id"], digest=q["digest"],
        start_sec=0, end_sec=24, tracks=["audio", "video"])).status_code == 409
    assert len(client.post("/api/jobs/t/excerpts", json=excerpt(frames=[dict(t=5, data=jpeg())] * 13,
                                                                 tracks=["audio", "video"])).json()["detail"]) > 0
    # Calls per job are capped: five for Advanced.
    assert job.ledger.max_calls == 5
    job.ledger.attempts = 5
    assert not client.post("/api/jobs/t/excerpts", json=excerpt()).json()["allowed"]
    assert not calls


@pytest.mark.parametrize("stated,unit,direction,match", [
    ("50", "percent", "decrease", "conflict"),
    ("25", "percent", "decrease", "consistent"),
    ("2", "points", "decrease", "consistent"),
    ("25", "percent", "increase", "conflict"),
])
def test_visual_comparison_eight_to_six(studio, stated, unit, direction, match):
    client, _ = studio
    base = dict(claim_id="C1", frame_sec=12.5, labels=["2023", "2024"], values=["8%", "6%"], units="%", period="2023–2024",
                before="8", after="6", rate=True, units_visible=True, axes_complete=True, labels_clear=True, same_series=True)
    r = client.post("/api/visual/compare", json=dict(base, stated=stated, stated_unit=unit, direction=direction)).json()
    assert r["match"] == match
    assert "2 percentage points" in r["calculation"] and "-25%" in r["calculation"]
    assert r["frame_sec"] == 12.5 and r["claim_id"] == "C1"


def test_visual_comparison_needs_comparable_frames(studio):
    client, _ = studio
    base = dict(claim_id="C1", frame_sec=1, before="8", after="6", rate=True, stated="50", direction="decrease",
                units_visible=True, axes_complete=False, labels_clear=True, same_series=True)
    r = client.post("/api/visual/compare", json=base).json()
    assert r["match"] == "inconclusive" and "cropped" in r["explanation"]
    r = client.post("/api/visual/compare", json=dict(base, axes_complete=True, before=None)).json()
    assert r["match"] == "inconclusive" and r["units"] == "not shown"


def test_report_accepts_advanced_records(studio):
    client, _ = studio
    import copy
    from backend.tests.test_release import POLITICAL
    data = copy.deepcopy(POLITICAL)
    data.update(tier="advanced", cross_checks=[dict(start_sec=5.1, end_sec=5.6, tracks=["audio"], original="45",
                                                    suggested="4.5", reason="Decimal heard.", review="accepted")],
                visual_checks=[dict(claim_id="C1", frame_sec=12.5, labels=["2023"], values=["8%", "6%"], units="%",
                                    period="2023–2024", calculation="6 − 8 = −2 percentage points.", match="conflict")])
    assert client.post("/api/reports/validate", json=data).status_code == 200
    data["cross_checks"][0]["tracks"] = ["audio", "screen"]
    assert client.post("/api/reports/validate", json=data).status_code == 422


def test_ordinals_are_not_amounts():
    from backend.app import claims
    found = [f.raw for f in claims.figures("The 10th conference follows the 9th; 2nd place and 3 million people.")]
    assert found == ["3 million"]


def test_pitch_ignores_music_outside_speech():
    from backend.app import audio
    rate, t = audio.RATE, np.arange(0, 6, 1 / audio.RATE)
    # A 330 Hz "intro tune" for two seconds, then a 140 Hz voice-like tone.
    x = np.where(t < 2, 0.3 * np.sin(2 * np.pi * 330 * t), 0.3 * np.sin(2 * np.pi * 140 * t)).astype(np.float32)
    everything = audio.measure(x, 6.0)
    speech_only = audio.measure(x, 6.0, [(2.2, 5.8)])
    assert everything["pitch_range_hz"][1] > 300 and everything["pitch_scope"] == "all voiced sound"
    assert abs(speech_only["pitch_median_hz"] - 140) < 5 and speech_only["pitch_range_hz"][1] < 160
    assert speech_only["pitch_scope"] == "recognized speech"


def test_pronunciation_limited_to_practice_audio():
    job = make("advanced", "practice")
    body = advanced.Excerpt(purpose="pronunciation", claim="welcome", start_sec=0,
                            end_sec=2, tracks=["audio"], audio=wav(2), limit_cents=30)
    quote = advanced.preview(job, body)
    assert quote["stage"] == "excerpt-pronunciation"
    request = advanced.build(job.result, body)[0]
    assert "Private remark" not in str(request)
    assert advanced.pronunciation(json.dumps(dict(result="uncertain", sound="x", exercise="x")))["sound"] == ""
    for patch in [dict(end_sec=6), dict(tracks=["audio","video"], frames=[advanced.Frame(t=1, data=jpeg())])]:
        with pytest.raises(advanced.HTTPException):
            advanced.check(job.result, body.model_copy(update=patch))
    with pytest.raises(advanced.HTTPException):
        advanced.check(make("advanced").result, body)
