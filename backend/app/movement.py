"""Local movement summaries. Only aggregate scores and timed events leave the pipeline."""
from statistics import median

import numpy as np

from .vision import usable_face

# Minimum change in the window mean on the model's 0–1 scale. Provisional.
SIGNALS = {
    "eye_closure": ("Eyelid closure", "eyeBlink", .09),
    "eye_narrow": ("Eye narrowing", "eyeSquint", .15),
    "eye_wide": ("Eye widening", "eyeWide", .12),
    "inner_brow": ("Inner brow lift", "browInnerUp", .15),
    "lip_down": ("Mouth corners down", "mouthFrown", .15),
    "brow_raise": ("Outer brow raise", "browOuterUp", .15),
    "brow_lower": ("Brow lowering", "browDown", .15),
    "lip_press": ("Lip press", "mouthPress", .12),
    "lip_pucker": ("Lip rounding", "mouthPucker", .15),
    "lip_stretch": ("Lip stretch", "mouthStretch", .12),
    "lip_corner": ("Lip corner raise", "mouthSmile", .15),
    "jaw_open": ("Jaw opening", "jawOpen", .10),
    "cheek_raise": ("Cheek raise", "cheekSquint", .15),
    "nose_wrinkle": ("Nose wrinkle", "noseSneer", .12),
}
# Blendshape intervals start at the clip median plus RISE, never below FLOOR, and end EXIT lower.
# (floor, rise) per signal. Brow values were checked against labels; the others keep the older rule.
RISE_FLOOR = {"brow_raise": (.20, .15), "brow_lower": (.20, .15)}
DEFAULT_RISE_FLOOR, EXIT, MIN_SEC = (.35, .22), .10, .15
# Eyelid closure is the share of the eye's usual opening that is lost, from landmark geometry.
# The usual opening is the median within OPEN_SEC on each side. One sample is enough for a blink.
CLOSED, REOPEN, OPEN_SEC = .40, .30, 10.0
# A landmark box that moves this many face heights away from its neighbours' median is a fitting error.
JUMP = .12


def sampling_rate(fps, seconds):
    # Multiples of 5 keep the pose and quality streams on their original clock.
    cap = 20 if seconds <= 90 else 15
    return max(5, min(cap, int(fps or 5) // 5 * 5))


def scores(face):
    if face.get("faces") != 1:
        return {}
    if face.get("excluded") or not usable_face(face):
        return {}
    shapes = face["shapes"]
    result = {}
    for key, (_, base, _) in SIGNALS.items():
        if base in shapes:
            result[key] = shapes[base]
        elif base+"Left" in shapes and base+"Right" in shapes:
            left, right = shapes[base+"Left"], shapes[base+"Right"]
            result[key] = min(left, right) if key == "eye_closure" else (left + right) / 2
    if result:
        # Private keys feed the steps below and never reach the report.
        result["_box"] = tuple(face["box"])
        if face.get("eyes") and None not in face["eyes"]:
            result["_eyes"] = tuple(face["eyes"])
    return result


def unsteady(samples, rate):
    """Times of one- or two-sample landmark jumps that return to where the neighbours are."""
    boxed = [(t, row["_box"]) for t, row, _ in samples if "_box" in row]
    found = set()
    for n, (t, (x0, y0, x1, y1)) in enumerate(boxed):
        near = [b for u, b in boxed[max(0, n-3):n+4] if abs(u - t) <= 3.5 / rate]
        if len(near) < 5:
            continue
        h = median(b[3] - b[1] for b in near)
        cx, cy = median((b[0]+b[2]) / 2 for b in near), median((b[1]+b[3]) / 2 for b in near)
        if h > 0 and max(abs((x0+x1)/2 - cx), abs((y0+y1)/2 - cy), abs(y1-y0 - h)) / h > JUMP:
            found.add(t)
    return found


def eyelids(samples):
    """Per-sample closure: 1 minus opening over the usual opening, averaged over both eyes."""
    rows = [(n, t, row["_eyes"]) for n, (t, row, _) in enumerate(samples) if "_eyes" in row]
    if not rows:
        return {}
    times = np.array([t for _, t, _ in rows])
    eyes = np.array([e for _, _, e in rows], dtype=float)
    result, lo, hi = {}, 0, 0
    for k, t in enumerate(times):
        while times[lo] < t - OPEN_SEC:
            lo += 1
        while hi < len(times) and times[hi] <= t + OPEN_SEC:
            hi += 1
        usual = np.median(eyes[lo:hi], axis=0)
        lost = 1 - eyes[k] / np.maximum(usual, 1e-6)
        result[rows[k][0]] = round(float(np.clip(lost.mean(), 0, 1)), 4)
    return result


def prepare(samples, rate):
    """Drop landmark jumps and, when eyelid geometry exists, use it for eyelid closure."""
    jumps = unsteady(samples, rate)
    samples = [s for s in samples if s[0] not in jumps]
    closure = eyelids(samples)
    if len(closure) < rate:
        return samples, False
    result = []
    for n, (t, row, cut) in enumerate(samples):
        row = {k: v for k, v in row.items() if k != "eye_closure"}
        if n in closure:
            row["eye_closure"] = closure[n]
        result.append((t, row, cut))
    return result, True


def summarize(samples, rate, speech, duration):
    """Measure sustained excursions above the clip median with hysteresis and gap resets."""
    sampled = len(samples)
    samples, geometric = prepare(samples, rate)
    summary, events = {}, []
    for key, (label, _, _) in SIGNALS.items():
        values = [r[key] for _, r, _ in samples if key in r]
        if len(values) < rate:
            continue
        baseline = median(values)
        if key == "eye_closure" and geometric:
            threshold, reopen, shortest = CLOSED, REOPEN, 0
        elif key == "eye_closure":
            threshold = max(.55, baseline + .22)
            reopen, shortest = threshold - EXIT, MIN_SEC
        else:
            floor, rise = RISE_FLOOR.get(key, DEFAULT_RISE_FLOOR)
            threshold = max(floor, baseline + rise)
            reopen, shortest = threshold - EXIT, MIN_SEC
        active = None
        found = []
        groups = {"speech": [], "gap": []}
        index = 0
        for t, row, cut in samples:
            value = row.get(key)
            if active and (cut or value is None or value < reopen):
                finish = min(t, duration)
                if finish - active["start_sec"] >= shortest - .001:
                    found.append(dict(active, end_sec=finish))
                active = None
            if value is None:
                continue
            if speech:
                while index < len(speech) and speech[index][1] <= t:
                    index += 1
                speaking = index < len(speech) and speech[index][0] <= t
                groups["speech" if speaking else "gap"].append(value)
            if active is None and value >= threshold:
                active = dict(metric=key, label=label, start_sec=t, peak_sec=t, peak=value)
            if active and value > active["peak"]:
                active.update(peak_sec=t, peak=value)
        if active and duration - active["start_sec"] >= shortest and duration - samples[-1][0] <= 1.5 / rate:
            found.append(dict(active, end_sec=duration))
        for event in found:
            event["peak"] = round(event["peak"], 3)
        summary[key] = dict(label=label, median=round(baseline, 3), peak=round(max(values), 3),
                            threshold=round(threshold, 3), count=len(found),
                            active_sec=round(sum(e["end_sec"]-e["start_sec"] for e in found), 2),
                            **{name: round(sum(v)/len(v), 3) if len(v) >= rate else None
                               for name, v in groups.items()})
        events.extend(found)
    return dict(sample_fps=rate, sampled=sampled, valid=sum(bool(row) for _, row, _ in samples),
                signals=summary, events=sorted(events, key=lambda e: e["start_sec"]))


def windows(samples, rate, spans):
    samples, _ = prepare(samples, rate)
    result = {key: [] for key in SIGNALS}
    for start, end in spans:
        rows = [row for t, row, _ in samples if start <= t < end]
        for key in SIGNALS:
            values = [r[key] for r in rows if key in r]
            result[key].append(dict(start_sec=start, end_sec=end,
                                    value=round(sum(values)/len(values), 3) if len(values) >= rate else None,
                                    coverage=round(min(1, len(values)/((end-start)*rate)), 3)))
    return {key: rows for key, rows in result.items() if any(r["value"] is not None for r in rows)}


def unreliable(samples, rate, events):
    """Sample times to leave out of gaze and head readings: landmark jumps and closed eyelids."""
    closed = [(e["start_sec"], e["end_sec"]) for e in events if e["metric"] == "eye_closure"]
    times = unsteady(samples, rate)
    return times, closed
