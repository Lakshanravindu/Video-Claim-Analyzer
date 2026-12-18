from types import SimpleNamespace

import numpy as np

from backend import validate_faces
from backend.app import movement, pipeline, vision


def test_count_metrics_keep_unsafe_readings_separate():
    rows = [dict(expected=a, detected=b, usable=c) for a, b, c in
            [(0, 0, False), (2, 1, False), (1, 1, True), (1, 0, False), (0, 1, True)]]
    score = validate_faces.summarize(rows)
    assert score["correct"] == 2
    assert score["single_precision"] == .3333
    assert score["presence_recall"] == .6667
    assert score["multiple_as_single"] == score["unsafe_single"] == 1
    assert validate_faces.summarize([])["single_recall"] is None


def test_recent_group_dark_and_small_face_withhold_individual_readings(monkeypatch):
    tracker = vision.Faces()
    tracker.mp = SimpleNamespace(ImageFormat=SimpleNamespace(SRGB=0), Image=lambda **kwargs: None)
    tracker.last_multiple = -float("inf")
    single = dict(faces=1, box=[.2, .2, .6, .6], yaw=1, pitch=0, face_brightness=120,
                  shapes=dict(jawOpen=.8, eyeLookUpLeft=0))
    frames = iter([dict(faces=2), single, single, dict(single, face_brightness=30),
                   dict(single, box=[.1, .1, .12, .12])])
    tracker.landmarker = SimpleNamespace(detect_for_video=lambda *_: next(frames))
    monkeypatch.setattr(vision, "describe", lambda found, rgb: found)
    rows = [dict(t=t, face=tracker(np.zeros((1, 1, 3)), t)) for t in (1, 2, 2.1, 3, 4)]
    for i in (0, 1, 3, 4):
        face = rows[i]["face"]
        assert vision.camera_facing(face) is None and not movement.scores(face) and "yaw" not in face
    assert movement.scores(rows[2]["face"]) == {"jaw_open": .8, "_box": (.2, .2, .6, .6)}
    result = pipeline.summarize_faces(rows)
    assert result["usable"] == result["gaze_samples"] == 1
    assert result["valid"] == 4 and result["nods"] is None and result["camera_facing_fraction"] is None


def test_action_check_measures_interval_overlap_and_missing_samples():
    spec = dict(seconds=[0, 1, 2, 3, 4], signals={"jaw_open": dict(positive=[1, 2], exclude=[4])})
    samples = [(i/10, {} if i == 20 else {"jaw_open": .8 if i in (10, 11, 30, 31) else 0}, False)
               for i in range(50)]
    score = validate_faces.check_actions(spec, samples, 10, 5)["jaw_open"]
    assert score == dict(samples=4, positives=2, hits=1, unavailable=[2], missed=[2], extra=[3],
                         precision=.5, recall=.5)
