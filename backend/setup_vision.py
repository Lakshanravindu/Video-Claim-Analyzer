"""Run once from the repository root to install the local MediaPipe models.

Downloads Google's MediaPipe Face Landmarker (about 4 MB) and Pose Landmarker lite (about 6 MB)
task files into the ignored project cache. Models already present are kept. Jobs never download
models; without these files face or upper-body measurements are reported as unavailable.

    .venv\\Scripts\\python.exe backend/setup_vision.py          # every missing model
    .venv\\Scripts\\python.exe backend/setup_vision.py pose     # only the pose model
"""
import hashlib
import sys
import urllib.request

sys.path.insert(0, "backend")
from app.vision import MODEL, POSE_MODEL  # noqa: E402

BASE = "https://storage.googleapis.com/mediapipe-models/"
MODELS = {
    "face": (MODEL, BASE + "face_landmarker/face_landmarker/float16/1/face_landmarker.task"),
    "pose": (POSE_MODEL, BASE + "pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"),
}


def fetch(path, url):
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as out:
        while chunk := response.read(1 << 16):
            out.write(chunk)
    if partial.stat().st_size < 1_000_000:
        partial.unlink()
        raise SystemExit(f"Download of {path.name} incomplete. Try again.")
    partial.replace(path)


if __name__ == "__main__":
    wanted = sys.argv[1:] or list(MODELS)
    unknown = set(wanted) - set(MODELS)
    if unknown:
        raise SystemExit("Choose from: " + ", ".join(MODELS))
    import mediapipe  # noqa: F401  Confirms the package is installed before downloading.
    from app import vision
    for name in wanted:
        path, url = MODELS[name]
        if not path.is_file():
            fetch(path, url)
        with (vision.Faces() if name == "face" else vision.Poses()):
            pass
        print(f"{name.capitalize()} Landmarker ready:", hashlib.sha256(path.read_bytes()).hexdigest()[:16])
