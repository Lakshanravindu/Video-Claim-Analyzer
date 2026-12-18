"""Delivery measurements (Phase 4): speech, voice, picture quality, face and change markers.

Every measurement carries coverage. Missing measurements are reported as unavailable, never zero.
Nothing here feeds claim verification or the coaching score.
"""
import statistics

import numpy as np

from . import audio, changes, media, movement, speech, vision

VERSION = "1.1"
FPS = 5.0


def spans(flags, step=1 / FPS, minimum=0.6):
    """Merge per-frame flags [(seconds, bool)] into intervals."""
    out = []
    for t, flag in flags:
        if not flag:
            continue
        if out and t - out[-1][1] <= step * 1.5:
            out[-1][1] = t + step
        else:
            out.append([t, t + step])
    return [dict(start_sec=round(a, 2), end_sec=round(b, 2)) for a, b in out if b - a >= minimum]


def check(id, label, status, advice="", value=None, unit="", coverage=None, items=None, note=""):
    return dict(id=id, label=label, status=status, advice=advice, value=value, unit=unit,
                coverage=coverage, spans=items or [], note=note)


def audio_quality(a):
    if not a.get("available"):
        return [check("audio", "Sound", "unavailable", note=a.get("reason", ""))]
    rows = []
    level = a["speech_level_db"]
    rows.append(check("mic_level", "Microphone level", "warning" if level is None or level < -35 else "ok",
                      "Move closer to the microphone or raise the input level." if level is None or level < -35 else "",
                      level, "dBFS"))
    clipped = a["clipped_fraction"]
    rows.append(check("clipping", "Clipping", "warning" if clipped > 0.001 else "ok",
                      "Lower the input gain. The loudest parts are distorted." if clipped > 0.001 else "",
                      round(clipped * 100, 3), "% of samples"))
    snr = a["snr_db"]
    noisy = snr is not None and (snr < 15 or (a["noise_floor_db"] or -100) > -45)
    rows.append(check("noise", "Background noise", "warning" if noisy else "unknown" if snr is None else "ok",
                      "Record in a quieter room or move away from fans and traffic." if noisy else "",
                      snr, "dB above the noise floor",
                      note="Estimated from the quietest tenth of the recording." if snr is not None
                      else "No quiet section or digital silence, so the noise floor cannot be estimated."))
    rows.append(check("sync", "Audio/video synchronization", "unknown",
                      note="Cannot be assessed automatically. Check lip movement during playback."))
    return rows


def summarize_faces(rows):
    valid = [r for r in rows if r["face"].get("faces") == 1]
    total = len(rows)
    if not total:
        return None
    facing = [vision.camera_facing(r["face"]) for r in valid]
    facing = [f for f in facing if f is not None]
    yaw = [r["face"]["yaw"] for r in valid if "yaw" in r["face"]]
    pitch = [r["face"]["pitch"] for r in valid if "pitch" in r["face"]]
    def shape_series(*keys):
        shapes = (r["face"]["shapes"] for r in valid)
        return [sum(row[k] for k in keys) / len(keys) for row in shapes if all(k in row for k in keys)]
    brow = shape_series("browInnerUp", "browOuterUpLeft", "browOuterUpRight")
    jaw = shape_series("jawOpen")
    smile = shape_series("mouthSmileLeft", "mouthSmileRight")
    press = shape_series("mouthPressLeft", "mouthPressRight")
    moves = [abs(b["face"]["yaw"] - a["face"]["yaw"]) * FPS for a, b in zip(valid, valid[1:])
             if "yaw" in a["face"] and "yaw" in b["face"] and b["t"] - a["t"] <= 1.5 / FPS]
    usable = sum(not r["face"].get("excluded") for r in valid)
    enough = usable >= 10
    nod_spans = nods(rows)
    iqr = lambda v: round(float(np.percentile(v, 90) - np.percentile(v, 10)), 3) if len(v) >= 10 else None
    return dict(
        sampled=total, valid=len(valid), sample_fps=FPS,
        visible_fraction=round(len(valid) / total, 3),
        multiple_faces_fraction=round(sum(r["face"].get("faces", 0) > 1 for r in rows) / total, 3),
        camera_facing_fraction=round(sum(facing) / len(facing), 3) if len(facing) >= 10 else None,
        yaw_median=round(statistics.median(yaw), 1) if enough and yaw else None,
        pitch_median=round(statistics.median(pitch), 1) if enough and pitch else None,
        yaw_variation=round(statistics.pstdev(yaw), 1) if enough and len(yaw) > 1 else None,
        head_movement_deg_s=round(statistics.median(moves), 1) if len(moves) >= 10 else None,
        brow_variation=iqr(brow), mouth_variation=iqr(jaw),
        smile_like_fraction=round(sum(s > 0.5 for s in smile) / len(smile), 3) if len(smile) >= 10 else None,
        lip_press_fraction=round(sum(p > 0.5 for p in press) / len(press), 3) if len(press) >= 10 else None,
        usable=usable, usable_fraction=round(usable/total, 3), gaze_samples=len(facing),
        nods=len(nod_spans) if enough else None,
        nods_per_min=round(len(nod_spans) / (usable / FPS / 60), 1) if usable >= 150 else None,
        nod_spans=nod_spans[:60],
        notes=["Tiny or dark faces and the first second after multiple faces are excluded from individual readings.",
               "Camera-facing time is approximate, especially with notes, teleprompters or side cameras.",
               "Mouth movement includes articulation while speaking.",
               "Angles are relative to the camera and come from a face model, not a calibrated sensor."])


AWAY_SEC = 2.0           # looking away from the camera for at least this long is listed; provisional
AWAY_GAP = 0.6           # unreadable samples (blinks, glitches) shorter than this do not end a look-away


def facing_timeline(rows, duration):
    """Per-second share of readable samples facing the camera, and spans of looking away."""
    marks = [(r["t"], vision.camera_facing(r["face"])) for r in rows if r["face"].get("faces") == 1]
    bins = [[0, 0] for _ in range(int(duration) + 1)]
    for t, f in marks:
        if f is not None and 0 <= t < len(bins):
            bins[int(t)][0] += f
            bins[int(t)][1] += 1
    values = [round(a / n, 2) if n else None for a, n in bins]
    spans, run = [], None
    def close(run):
        # A run is [first, last] times of samples facing away; each sample covers 1 / FPS.
        if run and run[1] + 1 / FPS - run[0] >= AWAY_SEC:
            spans.append(dict(start_sec=round(run[0], 2), end_sec=round(min(duration, run[1] + 1 / FPS), 2)))
    for t, f in marks:
        if f is False:
            if run and t - run[1] > AWAY_GAP + 1 / FPS:
                close(run)
                run = None
            run = [run[0] if run else t, t]
        elif f is True:
            close(run)
            run = None
    close(run)
    return dict(step_sec=1.0, values=values), spans[:60]


GESTURE_SPEED = 1.2      # shoulder widths per second; provisional
NOD_DEGREES, NOD_RETURN = 8.0, 3.0


def runs(rows, key):
    """Split rows into runs of consecutive samples where key(row) holds and no frame is skipped."""
    out, current = [], []
    for r in rows:
        if key(r) and current and r["t"] - current[-1]["t"] <= 1.5 / FPS:
            current.append(r)
        else:
            if len(current) > 1:
                out.append(current)
            current = [r] if key(r) else []
    if len(current) > 1:
        out.append(current)
    return out


def merge(items, gap=0.6):
    out = []
    for a, b in sorted(items):
        if out and a - out[-1][1] <= gap:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [dict(start_sec=round(a, 2), end_sec=round(b, 2)) for a, b in out]


def wrist_motion(rows):
    """Per-sample fastest wrist speed relative to the shoulders, in shoulder widths per second."""
    motion = []
    for run in runs(rows, lambda r: r["pose"].get("shoulders")):
        for a, b in zip(run, run[1:]):
            dt = b["t"] - a["t"]
            speeds = [np.hypot(b["pose"]["wrists"][k][0] - a["pose"]["wrists"][k][0],
                               b["pose"]["wrists"][k][1] - a["pose"]["wrists"][k][1]) / dt
                      for k in a["pose"]["wrists"] if k in b["pose"]["wrists"]]
            if speeds:
                motion.append((b["t"], max(speeds)))
    return motion


def gestures(rows):
    """Hand movements lasting at least 0.4 s while a wrist is visible. Descriptive only."""
    motion = wrist_motion(rows)
    # A centered three-sample mean (0.6 s) keeps one slow sample from splitting a movement.
    smooth = [(t, np.mean([s2 for t2, s2 in motion[max(0, i - 1):i + 2] if abs(t2 - t) <= 1.5 / FPS]))
              for i, (t, _) in enumerate(motion)]
    moving = [(t, s > GESTURE_SPEED) for t, s in smooth]
    events, start, last, count = [], None, None, 0
    for t, flag in moving + [(float("inf"), False)]:
        if flag and start is not None and t - last <= 1.5 / FPS:
            last, count = t, count + 1
            continue
        if start is not None and count >= 2:
            events.append((start - 1 / FPS, last))
        start, last, count = (t, t, 1) if flag else (None, None, 0)
    return merge(events)


def repetitive(rows):
    """Windows where a wrist moves up and down with a regular rhythm (0.4-2 s period, 3+ cycles)."""
    found = []
    for side in ("left", "right"):
        for run in runs(rows, lambda r, s=side: r["pose"].get("shoulders") and s in r["pose"]["wrists"]):
            y = np.array([r["pose"]["wrists"][side][1] for r in run])
            for i in range(0, len(y) - 29, 10):
                part = y[i:i + 30] - y[i:i + 30].mean()
                if np.percentile(part, 90) - np.percentile(part, 10) < 0.15 or not part.any():
                    continue
                denom = float((part ** 2).sum())
                best = max(range(2, 11), key=lambda lag: float((part[:-lag] * part[lag:]).sum()))
                if float((part[:-best] * part[best:]).sum()) / denom >= 0.6 and 30 / best >= 3:
                    found.append((run[i]["t"], run[i + 29]["t"]))
    return merge(found)


def nods(rows):
    """Nod-like head movements: pitch moves 8+ degrees and returns within 3 degrees inside 1.2 s."""
    spans_out = []
    for run in runs(rows, lambda r: r["face"].get("faces") == 1 and "pitch" in r["face"]):
        p = [r["face"]["pitch"] for r in run]
        i = 0
        while i < len(p) - 2:
            end = min(len(p), i + 7)
            peak = max(range(i + 1, end), key=lambda j: abs(p[j] - p[i]))
            back = next((k for k in range(peak + 1, end) if abs(p[k] - p[i]) <= NOD_RETURN), None)
            if abs(p[peak] - p[i]) >= NOD_DEGREES and back is not None:
                start = max(j for j in range(i, peak) if abs(p[j] - p[i]) <= 1.0)   # last still sample
                spans_out.append((run[start]["t"], run[back]["t"]))
                i = back
            else:
                i += 1
    return merge(spans_out, gap=0)


def summarize_body(rows):
    total = len(rows)
    if not total:
        return None
    valid = [r for r in rows if r["pose"].get("shoulders")]
    hands = [r for r in valid if r["pose"]["wrists"]]
    events = gestures(rows)
    hands_minutes = len(hands) / FPS / 60
    moves, tilts = [], [r["pose"]["tilt"] for r in valid]
    for run in runs(rows, lambda r: r["pose"].get("shoulders")):
        for a, b in zip(run, run[1:]):
            w = (a["pose"]["width"] + b["pose"]["width"]) / 2
            moves.append(np.hypot(b["pose"]["mid"][0] - a["pose"]["mid"][0], b["pose"]["mid"][1] - a["pose"]["mid"][1])
                         / w / (b["t"] - a["t"]))
    # A posture shift: the 2 s before and the 2 s after a point differ by over 0.3 shoulder widths.
    found = []
    for i in range(10, len(valid) - 9, 5):
        before, after = valid[i - 10:i], valid[i:i + 10]
        if after[-1]["t"] - before[0]["t"] > 5:
            continue
        def center(part):
            return (np.median([r["pose"]["mid"][0] for r in part]), np.median([r["pose"]["mid"][1] for r in part]),
                    np.median([r["pose"]["width"] for r in part]))
        (x0, y0, w0), (x1, y1, w1) = center(before), center(after)
        if np.hypot(x1 - x0, y1 - y0) / ((w0 + w1) / 2) > 0.3:
            found.append((before[0]["t"], after[-1]["t"]))
    shifts = merge(found, gap=0)
    enough = len(valid) >= 10
    return dict(
        sampled=total, valid=len(valid), sample_fps=FPS,
        upper_body_visible_fraction=round(len(valid) / total, 3),
        multiple_people_fraction=round(sum(r["pose"].get("people", 0) > 1 for r in rows) / total, 3),
        hands_visible_fraction=round(len(hands) / len(valid), 3) if enough else None,
        gestures=len(events), gestures_per_min=round(len(events) / hands_minutes, 1) if hands_minutes >= 1 / 3 else None,
        gesture_spans=events[:80], repetitive_spans=repetitive(rows)[:40],
        shoulder_movement_sw_s=round(float(np.median(moves)), 3) if len(moves) >= 10 else None,
        shoulder_tilt_median=round(float(np.median(tilts)), 1) if enough else None,
        posture_shifts=len(shifts), posture_spans=shifts[:40],
        notes=["Gestures are counted only while a wrist is visible. Hands outside the frame are not counted.",
               "Counts describe movement. They do not show meaning, confidence, emotion or honesty and are never scored.",
               "Speed thresholds are provisional and not yet calibrated on annotated clips."])


def visual_quality(rows, faces_on, pose_on=False):
    if not rows:
        return [check("picture", "Picture", "unavailable", note="No frames could be decoded.")]
    n = len(rows)
    def share(key):
        return round(sum(r[key] for r in rows) / n, 3)
    for r in rows:
        f = r["face"]
        bright = f.get("face_brightness", r["q"]["brightness"])
        r["blank"] = r["q"]["contrast"] < 5
        r["dark"] = not r["blank"] and (bright < 60 if f.get("faces") == 1 else r["q"]["brightness"] < 50)
        r["bright"] = r["q"]["overexposed"] > 0.3
        r["blur"] = not r["blank"] and r["q"]["sharpness"] < 20
    out = [
        check("lighting", "Lighting", "warning" if share("dark") > 0.2 else "ok",
              "Move the light in front of you." if share("dark") > 0.2 else "",
              round(share("dark") * 100, 1), "% of frames dark",
              items=spans([(r["t"], r["dark"]) for r in rows])),
        check("exposure", "Overexposure", "warning" if share("bright") > 0.2 else "ok",
              "Avoid a bright window or lamp behind you." if share("bright") > 0.2 else "",
              round(share("bright") * 100, 1), "% of frames", items=spans([(r["t"], r["bright"]) for r in rows])),
        check("blank", "Picture detail", "warning" if share("blank") > 0.1 else "ok",
              "Uncover the camera or check the video source." if share("blank") > 0.1 else "",
              round(share("blank") * 100, 1), "% of frames blank", items=spans([(r["t"], r["blank"]) for r in rows])),
        check("blur", "Sharpness", "warning" if share("blur") > 0.5 else "ok",
              "Clean the lens, focus and keep the camera steady." if share("blur") > 0.5 else "",
              round(share("blur") * 100, 1), "% of frames possibly blurred",
              note="Approximate. Plain backgrounds can look soft."),
    ]
    cuts = [r["t"] for r in rows if r["q"]["cut"]]
    out.append(check("cuts", "Suspected edits or camera changes", "warning" if cuts else "ok",
                     "Comparisons are split at these points." if cuts else "", len(cuts), "cuts",
                     items=[dict(start_sec=t, end_sec=round(t + 1 / FPS, 2)) for t in cuts]))
    if pose_on:
        upper = sum(bool(r["pose"].get("shoulders")) for r in rows) / n
        out.append(check("upper_body", "Upper-body framing", "warning" if upper < 0.5 else "ok",
                         "Sit back so your shoulders are in frame. Gestures are measured only while visible."
                         if upper < 0.5 else "", round(upper * 100, 1), "% of frames with both shoulders",
                         items=spans([(r["t"], not r["pose"].get("shoulders")) for r in rows])))
    if not faces_on:
        out.append(check("face", "Face visibility", "unavailable",
                         note="Face measurements need MediaPipe and the local model. Run backend/setup_vision.py."))
        return out
    none = [(r["t"], r["face"].get("faces") == 0) for r in rows]
    many = [(r["t"], r["face"].get("faces", 0) > 1) for r in rows]
    visible = sum(r["face"].get("faces") == 1 for r in rows) / n
    out.append(check("face", "Face visibility", "warning" if visible < 0.8 else "ok",
                     "Keep your face in frame and avoid covering it." if visible < 0.8 else "",
                     round(visible * 100, 1), "% of frames", items=spans(none)))
    if any(m for _, m in many):
        out.append(check("faces", "Multiple faces", "warning",
                         "Per-person face metrics are disabled for these intervals.", items=spans(many, minimum=0.2)))
    boxes = [r["face"]["box"] for r in rows if r["face"].get("faces") == 1]
    if len(boxes) >= 10:
        area = statistics.median((b[2]-b[0]) * (b[3]-b[1]) for b in boxes)
        offset = statistics.median(abs((b[0]+b[2])/2 - 0.5) for b in boxes)
        advice = "Move closer to the camera." if area < 0.03 else "Center yourself in the frame." if offset > 0.25 else ""
        out.append(check("framing", "Framing", "warning" if advice else "ok", advice,
                         round(area * 100, 1), "% of frame covered by face"))
    return out


def window_features(duration, words, pauses, a, frames, body=None):
    rows = {k: [] for k in ("pace_wpm", "pauses", "pitch_hz", "level_db")}
    if body is not None:
        rows.update({"gesture_rate": [], "shoulder_movement": []})
        events = body["events"]
    if frames and frames[0]["face"].get("faces") is not None:
        rows.update({k: [] for k in ("face_visible", "camera_facing", "head_yaw", "brow_movement")})
    first = words[0]["start_sec"] if words else None
    last = words[-1]["end_sec"] if words else None
    for start, end in changes.windows(duration):
        base = dict(start_sec=start, end_sec=end)
        if words:
            covered = max(0.0, min(end, last) - max(start, first)) / (end - start)
            count = sum(start <= (w["start_sec"] + w["end_sec"]) / 2 < end for w in words)
            rows["pace_wpm"].append({**base, "value": round(count / (end - start) * 60, 1) if covered >= 0.5 else None,
                                     "coverage": round(covered, 2)})
            rows["pauses"].append({**base, "value": sum(start <= p["start_sec"] < end for p in pauses) if covered >= 0.5 else None,
                                   "coverage": round(covered, 2)})
        if a.get("available"):
            mask = (a["_times"] >= start) & (a["_times"] < end)
            hz = a["_pitch"][mask]
            hz = hz[np.isfinite(hz)]
            voiced = len(hz) * audio.HOP / audio.RATE
            rows["pitch_hz"].append({**base, "value": round(float(np.median(hz)), 1) if voiced >= 1 else None,
                                     "coverage": round(min(1.0, voiced / 3), 2)})
            level = a["_level"][mask & a["_active"]]
            active = len(level) * audio.HOP / audio.RATE
            rows["level_db"].append({**base, "value": round(float(np.median(level)), 1) if active >= 1 else None,
                                     "coverage": round(min(1.0, active / 5), 2)})
        if "face_visible" in rows:
            inside = [f for f in frames if start <= f["t"] < end]
            valid = [f for f in inside if f["face"].get("faces") == 1]
            expected = (end - start) * FPS
            cover = round(min(1.0, len(inside) / expected), 2) if expected else 0
            rows["face_visible"].append({**base, "value": round(len(valid) / len(inside), 2) if inside else None,
                                         "coverage": cover})
            facing = [x for x in (vision.camera_facing(f["face"]) for f in valid) if x is not None]
            def coverage(values):
                return round(min(1, len(values) / expected), 2) if expected else 0
            warn = ["Gaze is approximate."]
            rows["camera_facing"].append({**base, "value": round(sum(facing) / len(facing), 2) if len(facing) >= 5 else None,
                                          "coverage": coverage(facing), "warnings": warn})
            yaw = [f["face"]["yaw"] for f in valid if "yaw" in f["face"]]
            rows["head_yaw"].append({**base, "value": round(statistics.median(yaw), 1) if len(yaw) >= 5 else None,
                                     "coverage": coverage(yaw)})
            brow = [f["face"]["shapes"]["browInnerUp"] for f in valid if "browInnerUp" in f["face"]["shapes"]]
            rows["brow_movement"].append({**base, "value": round(statistics.median(brow), 3) if len(brow) >= 5 else None,
                                          "coverage": coverage(brow)})
        if body is not None:
            inside = [f for f in body["frames"] if start <= f["t"] < end]
            hands = sum(bool(f["pose"].get("shoulders") and f["pose"]["wrists"]) for f in inside) / FPS
            count = sum(start <= e["start_sec"] < end for e in events)
            rows["gesture_rate"].append({**base, "value": round(count / hands * 60, 1) if hands >= 5 else None,
                                         "coverage": round(min(1.0, hands / (end - start)), 2),
                                         "warnings": ["Counted only while hands are visible."]})
            pairs = [m for t, m in body["shoulders"] if start <= t < end]
            rows["shoulder_movement"].append({**base, "value": round(float(np.median(pairs)), 3) if len(pairs) >= 10 else None,
                                              "coverage": round(min(1.0, len(pairs) / ((end - start) * FPS)), 2)})
    return {k: v for k, v in rows.items() if v}


def speech_spans(words, gap=0.3):
    """Merge recognized word times into speech spans for voice measurements."""
    spans = []
    for w in words:
        if spans and w["start_sec"] - spans[-1][1] <= gap:
            spans[-1][1] = max(spans[-1][1], w["end_sec"])
        else:
            spans.append([w["start_sec"], w["end_sec"]])
    return spans


def measure(path, stats, segments, cancel, visual=True, language="auto", progress=lambda s: None):
    duration = stats["duration_sec"]
    out = dict(measurement_version=VERSION, quality=[], voice={}, speech={}, face=None, body=None,
               changes=[], change_notes={}, series={}, windows={}, skipped=[], warnings=[])
    progress("Measuring voice and pauses…")
    words = speech.words_of(segments)
    try:
        a = audio.measure(media.pcm(path, cancel), duration, speech_spans(words))
    except InterruptedError:
        raise
    except Exception:
        a = dict(available=False, reason="Audio measurement failed.")
    out["speech"] = speech.measure(segments, duration, language, a.get("activity") or [])
    out["quality"].extend(audio_quality(a))
    if not out["speech"].get("available"):
        out["skipped"].append(out["speech"]["reason"])
    elif out["speech"].get("fillers_incomplete"):
        out["warnings"].append("Filler counts may be incomplete. The recognizer can omit disfluencies such as “um”.")
    frames, samples = [], []
    faces_on = pose_on = False
    if visual:
        progress("Checking picture and face…")
        faces_on, pose_on = vision.available(), vision.pose_available()
        size = media.analysis_size(stats.get("width", 320), stats.get("height", 180), longest=480 if faces_on else 320)
        rate = movement.sampling_rate(stats.get("fps"), duration) if faces_on else FPS
        previous = None
        tracker = vision.Faces() if faces_on else None
        poser = vision.Poses() if pose_on else None
        try:
            if tracker:
                tracker.__enter__()
            if poser:
                poser.__enter__()
            for i, (t, rgb) in enumerate(media.frames(path, cancel, size, rate, duration)):
                face = tracker(rgb, t) if tracker else {}
                coarse = i % int(rate / FPS) == 0
                if coarse:
                    q, previous = vision.frame_quality(rgb, previous)
                if tracker:
                    samples.append((t, movement.scores(face), coarse and q["cut"]))
                if not coarse:
                    continue
                pose = poser(rgb, t) if poser else {}
                frames.append(dict(t=t, q=q, face=face, pose=pose))
        except InterruptedError:
            raise
        except Exception:
            out["warnings"].append("Video measurement stopped early. Results cover the decoded part only.")
        finally:
            if tracker:
                tracker.__exit__(None, None, None)
            if poser:
                poser.__exit__(None, None, None)
        out["quality"].extend(visual_quality(frames, faces_on, pose_on))
        if pose_on:
            out["body"] = summarize_body(frames)
        else:
            out["skipped"].append("Upper-body and gesture measurements: MediaPipe Pose Landmarker is not installed.")
        if faces_on:
            moved = movement.summarize(samples, rate, speech_spans(words), duration) if frames else None
            if moved:
                jumps, closed = movement.unreliable(samples, rate, moved["events"])
                for f in frames:
                    face = f["face"]
                    if f["t"] in jumps and face.get("faces") == 1:
                        # A landmark fitting error: keep the face count, drop the head and eye readings.
                        f["face"] = dict(faces=1, box=face["box"], face_brightness=face["face_brightness"],
                                         shapes={}, excluded=True)
                    elif any(a <= f["t"] < b for a, b in closed):
                        face["eyes_closed"] = True
            out["face"] = summarize_faces(frames)
            if out["face"]:
                out["face"]["movement"] = moved
                out["face"]["facing_series"], out["face"]["away_spans"] = facing_timeline(frames, duration)
        else:
            out["skipped"].append("Face, gaze and head measurements: MediaPipe Face Landmarker is not installed.")
        if stats.get("fps") and stats["fps"] < FPS:
            out["warnings"].append(f"Source frame rate {stats['fps']} fps is below the {FPS:g} fps sampling rate.")
    else:
        out["skipped"].append("Visual measurements skipped by the audio-only setting.")
    out["skipped"].append("Blink rate: eyelid closure intervals are listed, but a per-minute rate has been checked on two labeled clips only.")
    if a.get("available"):
        out["voice"] = {k: v for k, v in a.items() if not k.startswith("_") and k not in ("series", "activity")}
        out["series"].update(a["series"])
    else:
        out["voice"] = dict(available=False, reason=a.get("reason", ""))
    cuts = [f["t"] for f in frames if f["q"]["cut"]]
    pauses = (out["speech"].get("pauses") or {}).get("items", [])
    body = None
    if pose_on and out.get("body"):
        shoulder = []
        for run in runs(frames, lambda r: r["pose"].get("shoulders")):
            for x, y in zip(run, run[1:]):
                w = (x["pose"]["width"] + y["pose"]["width"]) / 2
                shoulder.append((y["t"], float(np.hypot(y["pose"]["mid"][0] - x["pose"]["mid"][0],
                                                        y["pose"]["mid"][1] - x["pose"]["mid"][1]) / w / (y["t"] - x["t"]))))
        body = dict(frames=frames, events=out["body"]["gesture_spans"], shoulders=shoulder)
    features = window_features(duration, words, pauses, a, frames if faces_on else [], body)
    if samples:
        features.update(movement.windows(samples, rate, changes.windows(duration)))
    out["windows"] = features
    out["changes"], out["change_notes"] = changes.timeline(features, cuts, duration)
    if duration < changes.WINDOW * 1 + changes.STRIDE * (changes.MIN_WINDOWS - 1):
        out["warnings"].append("Clip too short for change markers. Raw values only.")
    return out
