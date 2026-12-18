"""Run once from the repository root to install the local Face Landmarker model.

Downloads Google's MediaPipe Face Landmarker task file (about 4 MB) into the ignored project cache.
Jobs never download models; without this file face measurements are reported as unavailable.
"""
import hashlib
import sys
import urllib.request

sys.path.insert(0, "backend")
from app.vision import MODEL  # noqa: E402

URL = ("https://storage.googleapis.com/mediapipe-models/face_landmarker/"
       "face_landmarker/float16/1/face_landmarker.task")

if __name__ == "__main__":
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    partial = MODEL.with_suffix(".part")
    with urllib.request.urlopen(URL, timeout=60) as response, partial.open("wb") as out:
        while chunk := response.read(1 << 16):
            out.write(chunk)
    if partial.stat().st_size < 1_000_000:
        partial.unlink()
        raise SystemExit("Download incomplete. Try again.")
    partial.replace(MODEL)
    import mediapipe  # noqa: F401  Confirms the package is installed.
    from app import vision
    with vision.Faces():
        pass
    print("Face Landmarker ready:", hashlib.sha256(MODEL.read_bytes()).hexdigest()[:16])
