"""Local movement summaries. Only aggregate scores and timed events leave the pipeline."""
from statistics import median

from .vision import usable_face

# Minimum change in the window mean on the model's 0–1 scale. Provisional.
SIGNALS = {
    "eye_closure": ("Eyelid closure", "eyeBlink", .09),
    "eye_narrow": ("Eye narrowing", "eyeSquint", .15),
    "eye_wide": ("Eye widening", "eyeWide", .12),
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
    return result


def summarize(samples, rate, speech, duration):
    """Measure sustained excursions above the clip median with hysteresis and gap resets."""
    summary, events = {}, []
    for key, (label, _, _) in SIGNALS.items():
        values = [r[key] for _, r, _ in samples if key in r]
        if len(values) < rate:
            continue
        baseline = median(values)
        # Avoid treating low, fluctuating model noise as discrete events.
        threshold = max(.55 if key == "eye_closure" else .35, baseline + .22)
        active = None
        found = []
        groups = {"speech": [], "gap": []}
        index = 0
        for t, row, cut in samples:
            value = row.get(key)
            if active and (cut or value is None or value < threshold - .10):
                finish = min(t, duration)
                if finish - active["start_sec"] >= .15 - .001:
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
        if active and duration - active["start_sec"] >= .15 and duration - samples[-1][0] <= 1.5 / rate:
            found.append(dict(active, end_sec=duration))
        for event in found:
            event["peak"] = round(event["peak"], 3)
        summary[key] = dict(label=label, median=round(baseline, 3), peak=round(max(values), 3),
                            threshold=round(threshold, 3), count=len(found),
                            active_sec=round(sum(e["end_sec"]-e["start_sec"] for e in found), 2),
                            **{name: round(sum(v)/len(v), 3) if len(v) >= rate else None
                               for name, v in groups.items()})
        events.extend(found)
    return dict(sample_fps=rate, sampled=len(samples), valid=sum(bool(row) for _, row, _ in samples),
                signals=summary, events=sorted(events, key=lambda e: e["start_sec"]))


def windows(samples, rate, spans):
    result = {key: [] for key in SIGNALS}
    for start, end in spans:
        rows = [row for t, row, _ in samples if start <= t < end]
        for key in SIGNALS:
            values = [r[key] for r in rows if key in r]
            result[key].append(dict(start_sec=start, end_sec=end,
                                    value=round(sum(values)/len(values), 3) if len(values) >= rate else None,
                                    coverage=round(min(1, len(values)/((end-start)*rate)), 3)))
    return {key: rows for key, rows in result.items() if any(r["value"] is not None for r in rows)}
