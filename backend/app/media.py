"""Local media checks. All timestamps are seconds from playback start."""
import json
import math
import os
import re
import subprocess
import time
from pathlib import Path
from threading import Event

MAX_SECONDS = min(1800, int(os.getenv("MAX_VIDEO_SECONDS", "1800")))
MAX_BYTES = min(200, int(os.getenv("MAX_VIDEO_MB", "200"))) * 1_000_000


def run(args, cancel: Event, timeout=90, binary=False):
    if cancel.is_set():
        raise InterruptedError
    try:
        proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=not binary,
                                errors=None if binary else "replace")
    except FileNotFoundError:
        raise ValueError("Install FFmpeg and ffprobe to process video.") from None
    deadline = time.monotonic() + timeout
    try:
        while not cancel.is_set() and time.monotonic() < deadline:
            try:
                out, err = proc.communicate(timeout=0.25)
                if proc.returncode:
                    raise ValueError("Cannot decode this recording. Try an H.264 MP4 with audio.")
                return out, err
            except subprocess.TimeoutExpired:
                continue
        raise ValueError("Processing cancelled or timed out.")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.communicate()


def inspect_video(path: Path, cancel: Event):
    restricted = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"]
    raw, _ = run(["ffprobe", "-v", "error", *restricted, "-show_entries",
                  "format=duration,format_name:stream=codec_type,width,height,codec_name,duration,avg_frame_rate"
                  ":stream_side_data=rotation",
                  "-of", "json", str(path)], cancel, 15)
    data = json.loads(raw)
    streams = data.get("streams", [])
    video = next((x for x in streams if x["codec_type"] == "video"), None)
    if not video or not any(x["codec_type"] == "audio" for x in streams):
        raise ValueError("Choose a video with both picture and sound.")
    if video.get("width", 0) * video.get("height", 0) > 4096 * 2160:
        raise ValueError("Video exceeds 4K. Export at a lower resolution.")
    duration = float(data.get("format", {}).get("duration", 0))
    # MediaRecorder WebM streams often have no duration in their container header.
    if not duration and path.name == "input" and "webm" in data["format"]["format_name"]:
        indexed = path.with_name("indexed.webm")
        run(["ffmpeg", "-nostdin", "-v", "error", *restricted, "-i", str(path),
             "-map", "0:V:0", "-map", "0:a:0", "-c", "copy", "-t", str(MAX_SECONDS+1),
             str(indexed)], cancel)
        return inspect_video(indexed, cancel)
    if not math.isfinite(duration) or not 0 < duration <= MAX_SECONDS:
        raise ValueError(f"Choose a video with a known duration up to {MAX_SECONDS} seconds.")
    base = ["ffmpeg", "-nostdin", "-v", "info", "-xerror", "-threads", "2",
            *restricted, "-i", str(path)]
    frame, _ = run([*base, "-map", "0:V:0", "-frames:v", "1", "-vf", "scale=64:-2",
                    "-f", "framehash", "-"], cancel)
    if not any(line.startswith("0,") for line in frame.splitlines()):
        raise ValueError("No readable video frames.")
    _, log = run([*base, "-map", "0:a:0", "-t", str(MAX_SECONDS+1), "-ac", "1",
                  "-ar", "16000", "-af", "silencedetect=noise=-40dB:d=0.7,volumedetect",
                  "-f", "null", "-"], cancel)
    volume = re.search(r"max_volume: (-?[\d.]+)", log)
    if not volume or float(volume[1]) < -60:
        raise ValueError("No audible sound detected. Check your microphone.")
    gaps = []
    start = None
    for kind, value in re.findall(r"silence_(start|end): ([\d.e+-]+)", log):
        if kind == "start":
            start = max(0, float(value))
        elif start is not None:
            end = min(duration, float(value))
            if end > start:
                gaps.append({"start_sec": round(start, 3), "end_sec": round(end, 3)})
            start = None
    width, height = video["width"], video["height"]
    rotation = next((abs(int(float(d.get("rotation", 0)))) for d in video.get("side_data_list", [])
                     if "rotation" in d), 0)
    if rotation % 180 == 90:
        width, height = height, width
    try:
        num, den = (float(x) for x in str(video.get("avg_frame_rate", "0/1")).split("/"))
        fps = round(num / den, 3) if den else 0
    except ValueError:
        fps = 0
    return dict(duration_sec=round(duration, 3), width=width, height=height, fps=fps,
                codec=video["codec_name"], peak_db=float(volume[1]), quiet_intervals=gaps)


RESTRICTED = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"]


def pcm(path, cancel, rate=16000):
    """Mono float PCM for acoustic analysis. Levels are not normalized."""
    import numpy as np
    raw, _ = run(["ffmpeg", "-nostdin", "-v", "error", *RESTRICTED, "-i", str(path), "-map", "0:a:0",
                  "-t", str(MAX_SECONDS), "-ac", "1", "-ar", str(rate), "-f", "f32le", "pipe:1"],
                 cancel, 120, binary=True)
    return np.frombuffer(raw, dtype="<f4").astype(np.float32)


def frames(path, cancel, size, fps=5.0, seconds=MAX_SECONDS):
    """Decode RGB frames incrementally at a fixed rate. Yields (seconds, HxWx3 uint8 array)."""
    import numpy as np
    width, height = size
    args = ["ffmpeg", "-nostdin", "-v", "error", "-threads", "2", *RESTRICTED, "-i", str(path),
            "-map", "0:V:0", "-t", str(min(seconds, MAX_SECONDS)),
            "-vf", f"fps={fps},scale={width}:{height}:flags=area", "-f", "rawvideo",
            "-pix_fmt", "rgb24", "pipe:1"]
    if cancel.is_set():
        raise InterruptedError
    try:
        proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL)
    except FileNotFoundError:
        raise ValueError("Install FFmpeg and ffprobe to process video.") from None
    step = width * height * 3
    deadline = time.monotonic() + 60 + seconds * 3
    limit = int(min(seconds, MAX_SECONDS) * fps) + 5
    try:
        for index in range(limit):
            if cancel.is_set() or time.monotonic() > deadline:
                raise InterruptedError
            chunk = proc.stdout.read(step)
            if len(chunk) < step:
                break
            yield round(index / fps, 3), np.frombuffer(chunk, np.uint8).reshape(height, width, 3)
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.communicate()


def analysis_size(width, height, longest=320):
    scale = longest / max(width, height, 1)
    return max(2, round(width * scale / 2) * 2), max(2, round(height * scale / 2) * 2)
