"""Frame quality and optional face measurements. Landmarks stay transient and are never returned.

Face measurements need MediaPipe and a local Face Landmarker model (run backend/setup_vision.py).
Without them, visual quality checks still run and face metrics are reported as unavailable.
"""
import math
from importlib.util import find_spec
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
MODEL = ROOT / ".cache" / "vision" / "face_landmarker.task"
LOOK = ("eyeLookOutLeft", "eyeLookOutRight", "eyeLookInLeft", "eyeLookInRight",
        "eyeLookUpLeft", "eyeLookUpRight", "eyeLookDownLeft", "eyeLookDownRight")
KEEP = {"browInnerUp", "browOuterUpLeft", "browOuterUpRight", "browDownLeft", "browDownRight",
        "jawOpen", "mouthSmileLeft", "mouthSmileRight", "mouthPressLeft", "mouthPressRight",
        "eyeBlinkLeft", "eyeBlinkRight", *LOOK}


def available():
    return find_spec("mediapipe") is not None and MODEL.is_file()


def luma(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def sharpness(gray):
    lap = (-4 * gray[1:-1, 1:-1] + gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:])
    return float(lap.var())


def thumb(gray, size=(18, 32)):
    h, w = gray.shape
    ys = (np.arange(size[0]) * h // size[0])
    xs = (np.arange(size[1]) * w // size[1])
    return gray[np.ix_(ys, xs)]


def frame_quality(rgb, previous=None):
    gray = luma(rgb.astype(np.float32))
    small = thumb(gray)
    cut = previous is not None and float(np.abs(small - previous).mean()) > 40
    return dict(brightness=float(gray.mean()), contrast=float(gray.std()),
                overexposed=float((gray >= 250).mean()), sharpness=sharpness(gray), cut=cut), small


def angles(matrix):
    """Approximate head yaw, pitch and roll in degrees from the facial transformation matrix."""
    r = np.asarray(matrix)[:3, :3]
    pitch = math.degrees(math.atan2(r[2, 1], r[2, 2]))
    yaw = math.degrees(math.asin(max(-1.0, min(1.0, -r[2, 0]))))
    roll = math.degrees(math.atan2(r[1, 0], r[0, 0]))
    return yaw, pitch, roll


class Faces:
    """Context manager around MediaPipe Face Landmarker in video mode."""

    def __enter__(self):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision
        self.mp = mp
        options = vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(MODEL)),
            running_mode=vision.RunningMode.VIDEO, num_faces=2,
            min_face_detection_confidence=0.5, min_face_presence_confidence=0.5,
            output_face_blendshapes=True, output_facial_transformation_matrixes=True)
        self.landmarker = vision.FaceLandmarker.create_from_options(options)
        return self

    def __exit__(self, *exc):
        self.landmarker.close()

    def __call__(self, rgb, seconds):
        image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        found = self.landmarker.detect_for_video(image, int(seconds * 1000))
        return describe(found, rgb)


def describe(found, rgb):
    """Reduce a landmarker result to a few per-frame numbers. Landmarks are discarded here."""
    faces = len(found.face_landmarks or [])
    if faces != 1:
        return dict(faces=faces)
    points = found.face_landmarks[0]
    xs = [p.x for p in points]
    ys = [p.y for p in points]
    box = [max(0.0, min(xs)), max(0.0, min(ys)), min(1.0, max(xs)), min(1.0, max(ys))]
    shapes = {c.category_name: float(c.score) for c in (found.face_blendshapes or [[]])[0]
              if c.category_name in KEEP}
    row = dict(faces=1, box=box, shapes=shapes)
    if found.facial_transformation_matrixes:
        row["yaw"], row["pitch"], row["roll"] = angles(found.facial_transformation_matrixes[0])
    h, w = rgb.shape[:2]
    x0, y0, x1, y1 = int(box[0]*w), int(box[1]*h), max(int(box[2]*w), int(box[0]*w)+1), max(int(box[3]*h), int(box[1]*h)+1)
    row["face_brightness"] = float(luma(rgb[y0:y1, x0:x1].astype(np.float32)).mean())
    return row


def camera_facing(row):
    """Near-camera estimate. Approximate: notes, teleprompters and side cameras confound it."""
    if row.get("faces") != 1 or "yaw" not in row:
        return None
    look = max((row["shapes"].get(k, 0.0) for k in LOOK), default=0.0)
    return abs(row["yaw"]) <= 15 and abs(row["pitch"]) <= 15 and look < 0.45
