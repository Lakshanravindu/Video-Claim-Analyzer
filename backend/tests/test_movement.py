from backend.app import changes, movement, pipeline, vision


def test_sampling_preserves_coarse_clock():
    assert movement.sampling_rate(30, 45) == 20
    assert movement.sampling_rate(25, 120) == 15
    assert movement.sampling_rate(12, 50) == 10
    assert movement.sampling_rate(None, 10) == 5


def test_movement_quality_and_bilateral_scores():
    face = dict(faces=1, face_brightness=120, box=[.3, .2, .6, .7], yaw=0, pitch=0,
                shapes=dict(eyeBlinkLeft=.8, eyeBlinkRight=.7, mouthPressLeft=.2, mouthPressRight=.4,
                            eyeLookUpLeft=.1))
    assert movement.scores(face)["eye_closure"] == .7
    assert round(movement.scores(face)["lip_press"], 2) == .3
    assert vision.camera_facing(face) is None
    assert not movement.scores(dict(face, faces=2))
    assert not movement.scores(dict(face, face_brightness=15))
    assert not movement.scores(dict(face, box=[.3, .3, .32, .32]))
    assert not movement.scores(dict(face, shapes={"eyeBlinkLeft": .8}))


def test_events_separate_at_cuts_and_missing_frames():
    rows = [(i/20, {} if i == 14 else {"jaw_open": .8 if 5 <= i < 20 else .1}, i == 10) for i in range(60)]
    m = movement.summarize(rows, 20, [[0, 1.2]], 3)
    assert [(e["start_sec"], e["end_sec"]) for e in m["events"]] == [(.25, .5), (.5, .7), (.75, 1)]
    s = m["signals"]["jaw_open"]
    assert s["speech"] > s["gap"] and s["gap"] == .1
    assert s["active_sec"] == .7 and s["median"] == .1
    assert movement.summarize(rows[:8], 20, [], .4)["signals"] == {}


def test_windows_compare_with_same_shot_only():
    rows = [(i/10, {"lip_press": .8 if i >= 500 else .1}, False) for i in range(650)]
    w = movement.windows(rows, 10, changes.windows(65))
    assert list(w) == ["lip_press"]
    changes_found, _ = changes.timeline(w, [], 65)
    assert changes_found[0]["baseline"] == .1 and changes_found[0]["direction"] == "higher"
    assert not changes.timeline(w, [50], 65)[0]
    assert not movement.windows([(0, {}, False)], 10, changes.windows(15))

def test_absent_shapes_are_unavailable_and_do_not_count_toward_coverage():
    rows = [dict(t=i/5, face=dict(faces=1, pitch=0, yaw=0, shapes={})) for i in range(75)]
    face = pipeline.summarize_faces(rows)
    assert face["lip_press_fraction"] is None and face["brow_variation"] is None
    windows = pipeline.window_features(15, [], [], {}, rows)
    assert windows["brow_movement"][0]["coverage"] == 0
    assert windows["camera_facing"][0]["coverage"] == 0
    assert windows["head_yaw"][0]["coverage"] == 1


def _row(t, eyes=(.3, .3), box=(.4, .2, .6, .5), **values):
    return (t, dict(values, _box=box, _eyes=eyes), False)


def test_eyelid_geometry_finds_one_sample_blink_and_ignores_narrowing():
    rows = [_row(i/15, eyes=(.05, .06) if i == 40 else (.22, .23) if 60 <= i < 75 else (.3, .3),
                 eye_closure=.1) for i in range(150)]
    m = movement.summarize(rows, 15, [], 10)
    closed = [e for e in m["events"] if e["metric"] == "eye_closure"]
    assert [(round(e["start_sec"], 3), round(e["end_sec"], 3)) for e in closed] == [(2.667, 2.733)]
    assert m["signals"]["eye_closure"]["threshold"] == movement.CLOSED


def test_landmark_jumps_are_dropped_before_events():
    rows = [_row(i/15, eyes=(.1, .1) if i == 40 else (.3, .3),
                 box=(.4, .3, .6, .6) if i == 40 else (.4, .2, .6, .5)) for i in range(150)]
    assert movement.unsteady(rows, 15) == {40/15}
    m = movement.summarize(rows, 15, [], 10)
    assert not m["events"] and m["valid"] == 149 and m["sampled"] == 150
    jumps, closed = movement.unreliable(rows, 15, m["events"])
    assert jumps == {40/15} and closed == []


def test_brow_threshold_follows_clip_baseline():
    rows = [_row(i/10, brow_lower=.28 if 50 <= i < 60 else .03, lip_press=.28 if 50 <= i < 60 else .03)
            for i in range(100)]
    m = movement.summarize(rows, 10, [], 10)
    assert m["signals"]["brow_lower"]["threshold"] == .2 and m["signals"]["lip_press"]["threshold"] == .35
    assert [e["metric"] for e in m["events"]] == ["brow_lower"]


def test_pipeline_hides_gaze_while_eyes_closed():
    face = dict(faces=1, yaw=0, pitch=0, shapes={"eyeLookUpLeft": .1}, eyes_closed=True)
    assert vision.camera_facing(face) is None
    assert vision.camera_facing(dict(face, eyes_closed=False)) is True
