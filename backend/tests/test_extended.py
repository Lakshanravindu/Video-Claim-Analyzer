"""Phase 7 extended coaching: presets, preset rubrics, practice plans and upper-body measurements."""
import json
import math
import types

import pytest
from fastapi.testclient import TestClient

from backend.app import changes, coaching, main, pipeline, plan, presets, vision
from backend.tests.test_release import PRACTICE, edited


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    with TestClient(main.app) as c:
        yield c


def test_every_preset_has_a_complete_rubric(client):
    data = client.get("/api/presets").json()
    assert set(data["presets"]) == {"interview", "business", "public_speaking", "academic", "news",
                                    "conversation", "debate", "pitch"}
    for key, p in data["presets"].items():
        assert sum(p["weights"].values()) == 100
        assert presets.checklist(key)
    assert "request" in data["presets"]["pitch"]["weights"] and "rebuttal" in data["presets"]["debate"]["weights"]
    assert [x for x, _ in presets.checklist("interview", "behavioral")] == ["Situation", "Task", "Action", "Result"]
    assert [x for x, _ in presets.checklist("interview", "technical")][-1] == "Verification"
    for banned in ("gaze", "gesture", "emotion", "accent", "confidence"):
        assert not any(banned in d for d in data["dimensions"])


def feedback(ratings, plan_steps=("Retry with a clear ask.",)):
    note = dict(segment=0, quote="We need funding.", explanation="Direct.", exercise="Repeat it.")
    return json.dumps(dict(coverage="answered", missing="", points=[], strengths=[note], improvements=[note],
                           ratings=[dict(dimension=d, rating=r, segment=0, quote="We need funding.", reason="Clear.")
                                    for d, r in ratings], rewrite="We need funding.", follow_up="How much?",
                           practice_plan=list(plan_steps)))


def test_pitch_coaching_uses_the_pitch_rubric():
    result = dict(question="Pitch your idea.", duration_sec=10, profile={"preset": "pitch", "kind": "general", "language": "en"},
                  segments=[dict(start_sec=0, end_sec=4, text="We need funding.")])
    body = coaching.Review(segments=[dict(index=0, text="We need funding.")], limit_cents=10)
    request, rows, points = coaching.payload(result, body)
    sent = json.loads(request["input"])
    assert sent["preset"]["id"] == "pitch" and "request" in sent["preset"]["dimensions"]
    assert any(item.startswith("Request") for item in sent["preset"]["checklist"])
    enum = request["text"]["format"]["schema"]["$defs"]["Rating"]["properties"]["dimension"]["enum"]
    assert set(enum) == set(presets.PRESETS["pitch"]["weights"])
    weights = coaching.weights_for(result["profile"])
    out = coaching.grounded(feedback([("relevance", 4), ("clarity", 4), ("request", 4), ("evidence", 2),
                                      ("conciseness", 4), ("pace", 4)]), rows, points, weights, "pitch")
    assert out["rated_weight"] == 90 and out["preset"] == "pitch"
    assert out["score"] == round(25 * (4 * 15 + 4 * 15 + 4 * 20 + 2 * 15 + 4 * 15 + 4 * 10) / 90, 1)
    with pytest.raises(ValueError):   # grammar is not part of the pitch rubric
        coaching.grounded(feedback([("relevance", 4), ("grammar", 4)]), rows, points, weights, "pitch")
    with pytest.raises(ValueError):   # a plan needs one to four steps
        coaching.grounded(feedback([("relevance", 4)], plan_steps=()), rows, points, weights, "pitch")


def test_upload_accepts_presets(client):
    bad = client.post("/api/jobs", data=dict(mode="practice", consent=True, preset="sales"),
                      files={"file": ("a.mp4", b"x", "video/mp4")})
    assert bad.status_code == 422
    assert client.get("/api/health").json()["phase"] >= 7


def test_practice_plan_rules(client):
    r = client.post("/api/practice/plan", json=dict(
        preset="pitch", language="en", checklist_reviewed=True, checklist_met=["Problem", "Solution"],
        points=[dict(point="How much?", coverage="unaddressed"), dict(point="When?", coverage="answered")],
        duration_sec=150, target_seconds=90, speech_available=True, wpm=190, fillers_per_min=6,
        longest_pause_sec=4, repetitions=5)).json()
    focus = [s["focus"] for s in r["steps"]]
    assert focus[:3] == ["Answer every part of the question", "Structure", "Fit the time"]
    assert len(r["steps"]) == 4 and r["omitted"] > 0
    assert "Audience, Evidence, Request" in r["steps"][1]["exercise"]
    assert all(s["source"] == "local" for s in r["steps"])
    # Sinhala speech is never held to the English pace or filler limits.
    si = plan.build(plan.PlanRequest(language="si", speech_available=True, wpm=220, fillers_per_min=12))
    assert [s["focus"] for s in si["steps"]] == ["Build on this attempt"]
    # An unchecked self-review is not treated as missing structure.
    quiet = plan.build(plan.PlanRequest(preset="debate", checklist_reviewed=False))
    assert quiet["steps"][0]["focus"] == "Build on this attempt"


def test_report_carries_preset_and_plan(client):
    report = {**PRACTICE, "preset": "pitch", "star_checklist": ["Problem", "Request"],
              "practice_plan": [dict(focus="Fit the time", exercise="Retry in 90 s.", reason="Ran long.", source="local")]}
    assert client.post("/api/reports/validate", json=report).status_code == 200
    bad = edited(report, ["practice_plan", 0, "source"], "coach")
    assert client.post("/api/reports/validate", json=bad).status_code == 422


def landmark(x, y, visibility=0.9):
    return types.SimpleNamespace(x=x, y=y, visibility=visibility, presence=0.9)


def test_pose_reduces_to_relative_numbers():
    points = [landmark(0.5, 0.5)] * 33
    points = list(points)
    points[11], points[12] = landmark(0.65, 0.6), landmark(0.35, 0.6)
    points[15], points[16] = landmark(0.7, 0.9), landmark(0.3, 1.2)   # right wrist is below the frame
    row = vision.describe_pose(types.SimpleNamespace(pose_landmarks=[points]))
    assert row["shoulders"] and abs(row["width"] - 0.3) < 1e-9 and abs(row["tilt"]) < 1e-9
    assert set(row["wrists"]) == {"left"} and row["wrists"]["left"] == pytest.approx((0.2 / 0.3, 0.3 / 0.3))
    assert "landmarks" not in json.dumps(row) and vision.describe_pose(
        types.SimpleNamespace(pose_landmarks=[points, points])) == dict(people=2)


def synthetic_frames(seconds=60):
    rows = []
    for k in range(int(seconds * pipeline.FPS)):
        t = round(k / pipeline.FPS, 2)
        y = 0.5
        if 10 <= t < 20:
            y += 0.4 * math.sin(2 * math.pi * t)          # rhythmic hand movement, 1 s period
        if 30 <= t < 30.8:
            y += 1.5 * (t - 30)                           # one short gesture
        mid_x = 0.5 if t < 45 else 0.62                   # the speaker shifts sideways at 45 s
        pitch = {40.0: 0, 40.2: 6, 40.4: 10, 40.6: 5, 40.8: 1}.get(t, 0.0)
        rows.append(dict(t=t, q={}, face=dict(faces=1, pitch=pitch, yaw=0.0, shapes={}),
                         pose=dict(people=1, shoulders=True, mid=(mid_x, 0.6), width=0.3, tilt=2.0,
                                   wrists={"left": (0.3, y)})))
    return rows


def test_body_summary_counts_gestures_rhythm_nods_and_shifts():
    rows = synthetic_frames()
    body = pipeline.summarize_body(rows)
    assert body["upper_body_visible_fraction"] == 1 and body["hands_visible_fraction"] == 1
    starts = [s["start_sec"] for s in body["gesture_spans"]]
    assert len(starts) == 2 and 9.5 <= starts[0] <= 10.5 and 29.5 <= starts[1] <= 30.2
    assert body["gestures_per_min"] == 2.0
    # Rhythm is found in 6-second windows, so span edges are accurate to about two seconds.
    assert len(body["repetitive_spans"]) == 1
    assert 8 <= body["repetitive_spans"][0]["start_sec"] <= 11 and 19 <= body["repetitive_spans"][0]["end_sec"] <= 22
    assert body["posture_shifts"] == 1 and 40 <= body["posture_spans"][0]["start_sec"] <= 46
    assert body["shoulder_tilt_median"] == 2.0
    face = pipeline.summarize_faces(rows)
    assert face["nods"] == 1 and face["nod_spans"][0]["start_sec"] == 40.0


def test_gesture_windows_feed_change_markers():
    rows = synthetic_frames()
    body = pipeline.summarize_body(rows)
    shoulders = [(b["t"], 0.0) for b in rows[1:]]
    features = pipeline.window_features(60, [], [], {}, [], dict(frames=rows, events=body["gesture_spans"], shoulders=shoulders))
    assert {"gesture_rate", "shoulder_movement"} <= set(features)
    rate = {w["start_sec"]: w["value"] for w in features["gesture_rate"]}
    assert rate[0.0] == 4.0 and rate[15.0] == 0 and rate[40.0] == 0
    assert "gesture_rate" in changes.VISUAL and changes.MIN_CHANGE["gesture_rate"] > 0


def test_face_model_route_serves_installed_model_or_404(client, tmp_path, monkeypatch):
    missing = tmp_path / "none.task"
    monkeypatch.setattr(vision, "MODEL", missing)
    assert client.get("/api/vision/face-model").status_code == 404
    missing.write_bytes(b"model-bytes")
    r = client.get("/api/vision/face-model")
    assert r.status_code == 200 and r.content == b"model-bytes"
