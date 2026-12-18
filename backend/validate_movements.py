"""Event-level check of timed facial movements against frame-labeled intervals. Local only.

Each labeled interval counts as found when an emitted interval of the same signal overlaps it,
allowing one sample period on each side. Emitted intervals that overlap no labeled or excluded
interval inside the labeled segments count as extra. Numbers only: no frames are written.
"""
import argparse
import hashlib
import json
import subprocess
import sys
from fractions import Fraction
from pathlib import Path
from threading import Event

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app import media, movement, pipeline, vision


def ratio(n, d):
    return round(n / d, 4) if d else None


def overlaps(a, b, slack=0.0):
    return a[0] - slack <= b[1] and b[0] - slack <= a[1]


def score(events, labels, exclude, segments, slack):
    found = [(e["start_sec"], e["end_sec"] - 1e-6) for e in events
             if any(overlaps((e["start_sec"], e["end_sec"]), s) for s in segments)]
    hits = [any(overlaps(lab, f, slack) for f in found) for lab in labels]
    matched = [f for f in found if any(overlaps(lab, f, slack) for lab in labels)]
    extra = [f for f in found if f not in matched and not any(overlaps(x, f, slack) for x in exclude)]
    tp, scored = len(matched), len(matched) + len(extra)
    precision, recall = ratio(tp, scored), ratio(sum(hits), len(labels))
    f1 = round(2 * precision * recall / (precision + recall), 4) if precision and recall else 0.0
    return dict(labeled=len(labels), found=sum(hits), emitted=scored, extra=len(extra),
                precision=precision, recall=recall, f1=f1,
                missed=[lab for lab, h in zip(labels, hits) if not h],
                extra_sec=[[round(a, 2), round(b, 2)] for a, b in extra])


def evaluate(path, spec):
    if hashlib.sha256(path.read_bytes()).hexdigest() != spec["sha256"]:
        raise ValueError(f"Video hash mismatch for {path.name}. Recheck annotations.")
    info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,avg_frame_rate,duration", "-of", "json", str(path)]))["streams"][0]
    duration = float(info["duration"])
    rate = movement.sampling_rate(float(Fraction(info["avg_frame_rate"])), duration)
    size = media.analysis_size(info["width"], info["height"], longest=480)
    samples, previous = [], None
    with vision.Faces() as tracker:
        for i, (t, rgb) in enumerate(media.frames(path, Event(), size, rate, duration)):
            face = tracker(rgb, t)
            coarse = i % (rate // pipeline.FPS) == 0
            if coarse:
                quality, previous = vision.frame_quality(rgb, previous)
            samples.append((t, movement.scores(face), coarse and quality["cut"]))
    summary = movement.summarize(samples, rate, [], duration)
    segments = spec["segments"]
    checks = {}
    for key, labels in spec["signals"].items():
        events = [e for e in summary["events"] if e["metric"] == key]
        checks[key] = score(events, labels["events"], labels.get("exclude", []), segments, 1 / rate)
    inside = {}
    for e in summary["events"]:
        if any(overlaps((e["start_sec"], e["end_sec"]), s) for s in segments):
            inside[e["metric"]] = inside.get(e["metric"], 0) + 1
    whole = {}
    for e in summary["events"]:
        whole[e["metric"]] = whole.get(e["metric"], 0) + 1
    return dict(id=spec["id"], role=spec["role"], fps=rate, sampled=summary["sampled"], valid=summary["valid"],
                checks=checks, events_in_segments=inside, events_whole_clip=whole)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT/".cache")
    parser.add_argument("--labels", type=Path, default=ROOT/"backend/validation/face_events.json")
    parser.add_argument("--video", action="append", default=[], metavar="ID=PATH",
                        help="Use PATH for the clip with this id instead of --root/file")
    parser.add_argument("--only", action="append", default=[], help="Evaluate only these ids")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    paths = dict(v.split("=", 1) for v in args.video)
    clips = []
    for spec in json.loads(args.labels.read_text(encoding="utf-8-sig")):
        if args.only and spec["id"] not in args.only:
            continue
        clip = evaluate(Path(paths.get(spec["id"], args.root/spec["file"])), spec)
        clips.append(clip)
        for key, c in clip["checks"].items():
            print(clip["id"], key, f"{c['found']}/{c['labeled']} found, {c['extra']} extra,",
                  f"precision {c['precision']}, recall {c['recall']}", flush=True)
    args.output.write_text(json.dumps(dict(version=pipeline.VERSION, clips=clips), indent=2)+"\n", encoding="utf8")


if __name__ == "__main__":
    main()
