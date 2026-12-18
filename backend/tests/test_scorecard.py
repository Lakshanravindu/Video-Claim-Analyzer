import json

import pytest

from backend.app import pipeline, scorecard


def result():
    words = lambda *items: [dict(text=t, start_sec=a, end_sec=b, probability=p) for t, a, b, p in items]
    return dict(
        duration_sec=20.0, question="Tell me about yourself.", profile={"preset": "interview", "kind": "general"},
        segments=[
            dict(start_sec=0.0, end_sec=10.0, text=" I led a team of five engineers.",
                 words=words(("I", 0.0, 0.3, .99), ("led", .3, .6, .95), ("a", .6, .7, .9), ("team", .7, 1.0, .97),
                             ("of", 1.0, 1.1, .99), ("five", 1.1, 1.5, .3), ("engineers.", 1.5, 2.2, .96))),
            dict(start_sec=10.0, end_sec=20.0, text=" Um, we shipped it on time.",
                 words=words(("Um,", 10.0, 10.4, .2), ("we", 10.5, 10.7, .99), ("shipped", 10.7, 11.1, .35),
                             ("it", 11.1, 11.2, .99), ("on", 11.2, 11.3, .99), ("time.", 11.3, 11.7, .99)))],
        delivery=dict(
            speech=dict(wpm=130, fillers_per_min=3.0, fillers=[dict(text="Um", start_sec=10.0, end_sec=10.4)],
                        repetitions=[], pauses=dict(items=[dict(start_sec=2.2, end_sec=5.0), dict(start_sec=5.5, end_sec=6.0)])),
            face=dict(camera_facing_fraction=.6, away_spans=[dict(start_sec=12.0, end_sec=15.5)], nod_spans=[],
                      facing_series=dict(step_sec=1.0, values=[1.0] * 10 + [0.2] * 10)),
            body=None))


def test_evidence_lists_timed_moments_and_skips_fillers_as_unclear():
    marks = scorecard.evidence(result())
    assert marks["away:0"]["start_sec"] == 12.0
    assert marks["filler:0"]["text"] == "Um"
    # Only the 2.8 s pause counts as long.
    assert [k for k in marks if k.startswith("pause")] == ["pause:0"]
    # "five" and "shipped" are unsure; the filler "Um," is not listed as an unclear word.
    assert [m["text"] for k, m in marks.items() if k.startswith("unclear")] == ["five", "shipped"]


def test_payload_sends_numbers_and_text_only():
    request, _, _ = scorecard.payload(result(), scorecard.Request(limit_cents=5))
    data = json.loads(request["input"])
    assert data["segments"][0]["eye_contact"] == 1.0 and data["segments"][1]["eye_contact"] == .2
    assert data["segments"][1]["away_sec"] == 3.5
    assert "words" not in json.dumps(data["segments"])
    assert request["store"] is False


def card(**extra):
    base = dict(
        segments=[dict(segment=0, eye_contact=90, body_language=None, voice=80, content=70),
                  dict(segment=1, eye_contact=40, body_language=None, voice=60, content=None),
                  dict(segment=7, eye_contact=0, body_language=0, voice=0, content=0)],
        summaries=[dict(category="eye_contact", text="Good start, then you looked away.")],
        good=[dict(category="content", evidence="seg:0", quote="led a team of five", note="Specific.", tip="Keep it.")],
        fix=[dict(category="eye_contact", evidence="away:0", quote="", note="Looked down.", tip="Look at the lens."),
             dict(category="voice", evidence="filler:9", quote="", note="Invented.", tip="-"),
             dict(category="content", evidence="seg:1", quote="not in the text", note="Invented.", tip="-")])
    base.update(extra)
    return json.dumps(base)


def test_grounding_takes_times_from_local_evidence_and_drops_unverifiable_items():
    r = result()
    out = scorecard.grounded(card(), r, scorecard.evidence(r))
    assert [x["segment"] for x in out["segments"]] == [0, 1]
    assert out["fix"] == [dict(category="eye_contact", kind="away", label="Looked away from the camera", text="3.5 s",
                               start_sec=12.0, end_sec=15.5, note="Looked down.", tip="Look at the lens.")]
    assert out["good"][0]["start_sec"] == 0.0 and out["good"][0]["text"] == "led a team of five"
    assert out["dropped"] == 2


def test_category_scores_are_duration_weighted_and_overall_needs_two():
    r = result()
    out = scorecard.grounded(card(), r, scorecard.evidence(r))
    scores = {c["key"]: c["score"] for c in out["categories"]}
    assert scores == dict(eye_contact=65, body_language=None, voice=70, content=70)
    assert out["overall"] == 68
    assert out["categories"][0]["summary"].startswith("Good start")
    single = card(segments=[dict(segment=0, eye_contact=None, body_language=None, voice=None, content=80)])
    assert scorecard.grounded(single, r, scorecard.evidence(r))["overall"] is None


def test_a_card_without_valid_segments_is_rejected():
    r = result()
    with pytest.raises(ValueError):
        scorecard.grounded(card(segments=[dict(segment=9, eye_contact=1, body_language=1, voice=1, content=1)]),
                           r, scorecard.evidence(r))


def test_look_away_spans_bridge_blinks_and_need_two_seconds():
    def row(t, facing):
        if facing is None:
            return dict(t=t, face=dict(faces=1, yaw=0, pitch=0, shapes={}, eyes_closed=True))
        return dict(t=t, face=dict(faces=1, yaw=0 if facing else 40, pitch=0, shapes={"eyeLookOutLeft": 0.0}))
    seq = [True] * 10 + [False] * 15 + [None] * 2 + [False] * 5 + [True] * 10 + [False] * 5 + [True] * 5
    series, spans = pipeline.facing_timeline([row(i / pipeline.FPS, f) for i, f in enumerate(seq)], len(seq) / pipeline.FPS)
    assert spans == [dict(start_sec=2.0, end_sec=6.4)]
    assert series["values"][:3] == [1.0, 1.0, 0.0]


def test_a_report_with_a_scorecard_validates_and_rejects_bad_scores():
    from fastapi.testclient import TestClient
    from backend.app.main import app
    from backend.tests.test_release import PRACTICE
    r = result()
    card = scorecard.grounded(json.dumps(json.loads(card_json())), r, scorecard.evidence(r))
    report = {**PRACTICE, "duration_sec": 20.0, "scorecard": card}
    if report.get("profile"):
        report["profile"] = {**report["profile"], "snapshot": {**report["profile"]["snapshot"], "duration": 20.0}}
    client = TestClient(app)
    ok = client.post("/api/reports/validate", json=report)
    assert ok.status_code == 200, ok.text
    assert ok.json()["scorecard"]["overall"] == card["overall"]
    bad = {**report, "scorecard": {**card, "overall": 140}}
    assert client.post("/api/reports/validate", json=bad).status_code == 422


def card_json():
    return card()


def test_the_estimate_assumes_a_full_card_of_output():
    from backend.app import coaching
    ledger = coaching.Ledger()
    quote = scorecard.preview(ledger, result(), scorecard.Request(limit_cents=30))
    request, _, _ = scorecard.payload(result(), scorecard.Request(limit_cents=30))
    text = len(json.dumps(request, ensure_ascii=False, sort_keys=True).encode())
    assert quote["estimated_usd"] * coaching.UNIT == pytest.approx((text // 3) * 80 + scorecard.EXPECTED_OUTPUT * 400)


def political():
    r = result()
    r.update(mode="political", question="", segments=r["segments"] + [
        dict(start_sec=20.0, end_sec=30.0, text=" Thank you, minister.", words=[])])
    r["delivery"]["speech"]["fillers"].append(dict(text="uh", start_sec=21.0, end_sec=21.3))
    r["duration_sec"] = 30.0
    return r


def test_speech_review_scores_only_chosen_turns_and_never_eye_contact():
    r = political()
    request, marks, chosen = scorecard.payload(r, scorecard.Request(limit_cents=30, segments=[1, 0]))
    data = json.loads(request["input"])
    assert chosen == [0, 1] and [s["segment"] for s in data["segments"]] == [0, 1]
    assert "question" not in data and request["instructions"] == scorecard.SPEECH_INSTRUCTIONS
    # The interviewer's filler at 21 s cannot be cited.
    assert "filler:1" not in marks and "filler:0" in marks
    out = scorecard.grounded(json.dumps(dict(
        segments=[dict(segment=0, eye_contact=90, body_language=None, voice=80, content=70),
                  dict(segment=2, eye_contact=None, body_language=None, voice=10, content=10)],
        summaries=[], good=[], fix=[dict(category="content", evidence="seg:2", quote="Thank you", note="x", tip="y")])),
        r, marks, chosen)
    scores = {c["key"]: c["score"] for c in out["categories"]}
    assert scores["eye_contact"] is None and scores["voice"] == 80
    assert out["fix"] == [] and [s["segment"] for s in out["segments"]] == [0]


def test_speech_review_rejects_turns_outside_the_recording():
    with pytest.raises(Exception, match="Choose segments"):
        scorecard.payload(political(), scorecard.Request(limit_cents=30, segments=[9]))


def test_interview_rubric_and_missing_camera():
    r = dict(result(), mode="practice")
    out = scorecard.grounded(card(clarity=90), r, scorecard.evidence(r))
    assert out["rated_weight"] == 60
    assert out["overall"] == 77
    assert scorecard.interview_average(dict(clarity=80, voice=70)) == (None, 30)
