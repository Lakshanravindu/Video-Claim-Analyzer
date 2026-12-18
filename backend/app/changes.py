"""Within-recording comparisons (section 5.3). Each signal is compared only with the same
speaker's own usable windows in this clip. There is no combined index and no emotional label."""
import statistics

from .movement import SIGNALS

WINDOW, STRIDE, MIN_WINDOWS, MIN_COVERAGE = 15.0, 5.0, 5, 0.5
VISUAL = {"camera_facing", "face_visible", "head_yaw", "brow_movement", "gesture_rate", "shoulder_movement"}
# Provisional minimum practical changes. Not yet calibrated on annotated clips.
MIN_CHANGE = {"pace_wpm": 25, "pauses": 2, "pitch_hz": 20, "level_db": 6,
              "camera_facing": 0.3, "face_visible": 0.3, "head_yaw": 12, "brow_movement": 0.15,
              "gesture_rate": 8, "shoulder_movement": 0.1}
UNITS = {"pace_wpm": "words/min", "pauses": "pauses >0.7 s", "pitch_hz": "Hz", "level_db": "dBFS",
         "camera_facing": "fraction", "face_visible": "fraction", "head_yaw": "degrees",
         "brow_movement": "blendshape score", "gesture_rate": "gestures/min", "shoulder_movement": "shoulder widths/s"}
LABELS = {"pace_wpm": "Pace", "pauses": "Pauses", "pitch_hz": "Median pitch", "level_db": "Speech level",
          "camera_facing": "Camera-facing time (approximate)", "face_visible": "Face visibility",
          "head_yaw": "Head turn", "brow_movement": "Eyebrow movement", "gesture_rate": "Hand gestures",
          "shoulder_movement": "Shoulder movement"}


for key, (label, _, threshold) in SIGNALS.items():
    VISUAL.add(key)
    MIN_CHANGE[key] = threshold
    UNITS[key] = "mean blendshape score"
    LABELS[key] = label


def windows(duration):
    out, start = [], 0.0
    while start + WINDOW <= duration + 1e-6:
        out.append((round(start, 2), round(start + WINDOW, 2)))
        start += STRIDE
    return out


def shots(cuts, duration):
    edges = [0.0, *sorted(cuts), duration + 1]
    return list(zip(edges, edges[1:]))


def detect(rows, metric, cuts, duration):
    """Return change events for one metric and a note explaining any skipped comparison."""
    usable = [r for r in rows if r["value"] is not None and r["coverage"] >= MIN_COVERAGE]
    groups = [usable]
    note = ""
    if cuts:
        # Split at edits. Windows that straddle a cut are excluded from every baseline.
        groups = [[r for r in usable if a <= r["start_sec"] and r["end_sec"] <= b] for a, b in shots(cuts, duration)]
        note = "Split at suspected edits."
    events = []
    for group in groups:
        if len(group) < MIN_WINDOWS:
            continue
        values = [r["value"] for r in group]
        median = statistics.median(values)
        mad = statistics.median(abs(v - median) for v in values)
        threshold = max(MIN_CHANGE[metric], 3 * 1.4826 * mad)
        for r in group:
            delta = r["value"] - median
            if abs(delta) >= threshold:
                events.append(dict(start_sec=r["start_sec"], end_sec=r["end_sec"], metric=metric,
                                   label=LABELS[metric], value=r["value"], baseline=round(median, 2),
                                   unit=UNITS[metric], coverage=r["coverage"],
                                   direction="higher" if delta > 0 else "lower",
                                   warnings=list(r.get("warnings", []))))
    if not any(len(g) >= MIN_WINDOWS for g in groups):
        note = (f"Needs {MIN_WINDOWS} usable 15-second windows"
                + (" within one shot" if cuts else "") + ". Showing raw values only.")
    return merge(events), note


def merge(events):
    out = []
    for e in sorted(events, key=lambda e: (e["metric"], e["direction"], e["start_sec"])):
        last = out[-1] if out else None
        if last and last["metric"] == e["metric"] and last["direction"] == e["direction"] and e["start_sec"] <= last["end_sec"]:
            last["end_sec"] = e["end_sec"]
            if abs(e["value"] - e["baseline"]) > abs(last["value"] - last["baseline"]):
                last["value"] = e["value"]
            last["coverage"] = min(last["coverage"], e["coverage"])
            last["warnings"] = sorted(set(last["warnings"]) | set(e["warnings"]))
        else:
            out.append(dict(e))
    return sorted(out, key=lambda e: e["start_sec"])


def timeline(features, cuts, duration):
    events, notes = [], {}
    for metric, rows in features.items():
        found, note = detect(rows, metric, cuts, duration)
        events.extend(found)
        if note:
            notes[metric] = note
    return sorted(events, key=lambda e: (e["start_sec"], e["metric"])), notes
