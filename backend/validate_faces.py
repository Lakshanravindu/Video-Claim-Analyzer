"""Local, timestamped face-count evaluation. No downloads, frame output or identity matching."""
import argparse
import hashlib
import json
import subprocess
import sys
from fractions import Fraction
from importlib.metadata import version
from pathlib import Path
from threading import Event

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app import media, movement, pipeline, vision


def ratio(n, d):
    return round(n / d, 4) if d else None


def summarize(rows):
    matrix = [[0]*3 for _ in range(3)]
    for r in rows:
        matrix[r["expected"]][r["detected"]] += 1
    positives = sum(sum(row) for row in matrix[1:])
    tp = sum(sum(row[1:]) for row in matrix[1:])
    predicted = tp + sum(matrix[0][1:])
    single = sum(row[1] for row in matrix)
    return dict(samples=len(rows), matrix=matrix,
                correct=sum(matrix[i][i] for i in range(3)),
                presence_precision=ratio(tp, predicted), presence_recall=ratio(tp, positives),
                single_precision=ratio(matrix[1][1], single),
                single_recall=ratio(matrix[1][1], sum(matrix[1])),
                multiple_as_single=matrix[2][1],
                usable_single=sum(r["usable"] and r["expected"] == 1 for r in rows),
                unsafe_single=sum(r["usable"] and r["expected"] != 1 for r in rows))


def check_actions(spec, samples, rate, duration):
    events = movement.summarize(samples, rate, [], duration)["events"]
    frames = {sec: scores for sec, scores, _ in samples}
    checks = {}
    for key, labels in spec["signals"].items():
        times = set(spec["seconds"]) - set(labels["exclude"])
        expected = set(labels["positive"])
        detected = {t for t in times if any(e["metric"] == key and e["start_sec"] <= t < e["end_sec"]
                                            for e in events)}
        tp = len(expected & detected)
        checks[key] = dict(samples=len(times), positives=len(expected), hits=tp,
                           unavailable=sorted(t for t in times if key not in frames[t]),
                           missed=sorted(expected - detected), extra=sorted(detected - expected),
                           precision=ratio(tp, len(detected)), recall=ratio(tp, len(expected)))
    return checks


def evaluate(path, spec, dim=False):
    if hashlib.sha256(path.read_bytes()).hexdigest() != spec["sha256"]:
        raise ValueError(f"Video hash mismatch for {path.name}. Recheck annotations.")
    info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,avg_frame_rate,duration", "-of", "json", str(path)]))["streams"][0]
    duration = float(info["duration"])
    rate = movement.sampling_rate(float(Fraction(info["avg_frame_rate"])), duration)
    size = media.analysis_size(info["width"], info["height"], longest=480)
    times = {spec["start"]+i*spec["step"]: int(y) for i, y in enumerate(spec["labels"].replace(" ", "")) if y!="?"}
    rows, samples, previous = [], [], None
    actions = spec.get("actions") if not dim else None
    # Run every intervening frame so the tracker has the same history as during playback analysis.
    with vision.Faces() as tracker:
        for i, (t, rgb) in enumerate(media.frames(path, Event(), size, rate, duration)):
            if dim:
                rgb = rgb // 5
            face = tracker(rgb, t)
            if actions:
                coarse = i % (rate // pipeline.FPS) == 0
                if coarse:
                    quality, previous = vision.frame_quality(rgb, previous)
                samples.append((t, movement.scores(face), coarse and quality["cut"]))
            if t not in times:
                continue
            row = dict(sec=t, expected=times[t], detected=min(2, face["faces"]), usable=bool(movement.scores(face)))
            if "turned" in spec and "yaw" in face:
                row.update(turned=t in spec["turned"], tilted=t in spec["tilted"],
                           yaw=round(face["yaw"], 1), roll=round(face["roll"], 1))
            rows.append(row)
            if not actions and len(rows) == len(times):
                break
    if len(rows) != len(times):
        raise ValueError(f"Missing timestamps for {path.name}")
    result = dict(id=spec["id"], dimmed=dim, fps=rate, **summarize(rows), rows=rows)
    if actions:
        result["actions"] = check_actions(actions, samples, rate, duration)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT/".cache")
    parser.add_argument("--labels", type=Path, default=ROOT/"backend/validation/face_samples.json")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dim", action="store_true", help="Also repeat head-turn test at 20 percent RGB")
    args = parser.parse_args()
    specs = json.loads(args.labels.read_text(encoding="utf-8-sig"))
    clips = []
    for spec in specs:
        clip = evaluate(args.root/spec["file"], spec)
        clips.append(clip)
        print(clip["id"], clip["correct"], "/", clip["samples"], flush=True)
    result = dict(version=pipeline.VERSION, mediapipe=version("mediapipe"),
                  model_sha256=hashlib.sha256(vision.MODEL.read_bytes()).hexdigest(),
                  clips=clips, overall=summarize([r for c in clips for r in c["rows"]]))
    if args.dim:
        result["stress_tests"] = [evaluate(args.root/s["file"], s, True) for s in specs if s["id"]=="head-turns"]
    args.output.write_text(json.dumps(result, indent=2)+"\n", encoding="utf8")


if __name__ == "__main__":
    main()
