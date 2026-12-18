"""Delivery measurements (Phase 4): speech, voice, picture quality, face and change markers.

Every measurement carries coverage. Missing measurements are reported as unavailable, never zero.
Nothing here feeds claim verification or the coaching score.
"""
import statistics

import numpy as np

from . import audio, changes, media, speech, vision

VERSION = "0.4"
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
    def shape(r, *keys):
        return sum(r["face"]["shapes"].get(k, 0.0) for k in keys) / len(keys)
    brow = [shape(r, "browInnerUp", "browOuterUpLeft", "browOuterUpRight") for r in valid]
    jaw = [shape(r, "jawOpen") for r in valid]
    smile = [shape(r, "mouthSmileLeft", "mouthSmileRight") for r in valid]
    press = [shape(r, "mouthPressLeft", "mouthPressRight") for r in valid]
    moves = [abs(b["face"]["yaw"] - a["face"]["yaw"]) * FPS for a, b in zip(valid, valid[1:])
             if "yaw" in a["face"] and "yaw" in b["face"] and b["t"] - a["t"] <= 1.5 / FPS]
    enough = len(valid) >= 10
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
        smile_like_fraction=round(sum(s > 0.5 for s in smile) / len(smile), 3) if enough else None,
        lip_press_fraction=round(sum(p > 0.5 for p in press) / len(press), 3) if enough else None,
        notes=["Camera-facing time is approximate, especially with notes, teleprompters or side cameras.",
               "Mouth movement includes articulation while speaking.",
               "Angles are relative to the camera and come from a face model, not a calibrated sensor."])


def visual_quality(rows, faces_on):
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


def window_features(duration, words, pauses, a, frames):
    rows = {k: [] for k in ("pace_wpm", "pauses", "pitch_hz", "level_db")}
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
            vcover = round(len(valid) / expected, 2) if expected else 0
            warn = ["Gaze is approximate."]
            rows["camera_facing"].append({**base, "value": round(sum(facing) / len(facing), 2) if len(facing) >= 5 else None,
                                          "coverage": vcover, "warnings": warn})
            yaw = [f["face"]["yaw"] for f in valid if "yaw" in f["face"]]
            rows["head_yaw"].append({**base, "value": round(statistics.median(yaw), 1) if len(yaw) >= 5 else None,
                                     "coverage": vcover})
            brow = [f["face"]["shapes"].get("browInnerUp", 0.0) for f in valid]
            rows["brow_movement"].append({**base, "value": round(statistics.median(brow), 3) if len(brow) >= 5 else None,
                                          "coverage": vcover})
    return {k: v for k, v in rows.items() if v}


def measure(path, stats, segments, cancel, visual=True, language="auto", progress=lambda s: None):
    duration = stats["duration_sec"]
    out = dict(measurement_version=VERSION, quality=[], voice={}, speech={}, face=None,
               changes=[], change_notes={}, series={}, windows={}, skipped=[], warnings=[])
    progress("Measuring voice and pauses…")
    try:
        a = audio.measure(media.pcm(path, cancel), duration)
    except InterruptedError:
        raise
    except Exception:
        a = dict(available=False, reason="Audio measurement failed.")
    words = speech.words_of(segments)
    out["speech"] = speech.measure(segments, duration, language, a.get("activity") or [])
    out["quality"].extend(audio_quality(a))
    if not out["speech"].get("available"):
        out["skipped"].append(out["speech"]["reason"])
    elif out["speech"].get("fillers_incomplete"):
        out["warnings"].append("Filler counts may be incomplete. The recognizer can omit disfluencies such as “um”.")
    frames = []
    faces_on = False
    if visual:
        progress("Checking picture and face…")
        faces_on = vision.available()
        size = media.analysis_size(stats.get("width", 320), stats.get("height", 180))
        previous = None
        tracker = vision.Faces() if faces_on else None
        try:
            if tracker:
                tracker.__enter__()
            for t, rgb in media.frames(path, cancel, size, FPS, duration):
                q, previous = vision.frame_quality(rgb, previous)
                face = tracker(rgb, t) if tracker else {}
                frames.append(dict(t=t, q=q, face=face))
        except InterruptedError:
            raise
        except Exception:
            out["warnings"].append("Video measurement stopped early. Results cover the decoded part only.")
        finally:
            if tracker:
                tracker.__exit__(None, None, None)
        out["quality"].extend(visual_quality(frames, faces_on))
        if faces_on:
            out["face"] = summarize_faces(frames)
        else:
            out["skipped"].append("Face, gaze and head measurements: MediaPipe Face Landmarker is not installed.")
        if stats.get("fps") and stats["fps"] < FPS:
            out["warnings"].append(f"Source frame rate {stats['fps']} fps is below the {FPS:g} fps sampling rate.")
    else:
        out["skipped"].append("Visual measurements skipped by the audio-only setting.")
    out["skipped"].append("Blink counts: brief events need a higher-rate pass validated on annotated clips.")
    if a.get("available"):
        out["voice"] = {k: v for k, v in a.items() if not k.startswith("_") and k not in ("series", "activity")}
        out["series"].update(a["series"])
    else:
        out["voice"] = dict(available=False, reason=a.get("reason", ""))
    cuts = [f["t"] for f in frames if f["q"]["cut"]]
    pauses = (out["speech"].get("pauses") or {}).get("items", [])
    features = window_features(duration, words, pauses, a, frames if faces_on else [])
    out["windows"] = features
    out["changes"], out["change_notes"] = changes.timeline(features, cuts, duration)
    if duration < changes.WINDOW * 1 + changes.STRIDE * (changes.MIN_WINDOWS - 1):
        out["warnings"].append("Clip too short for change markers. Raw values only.")
    return out
