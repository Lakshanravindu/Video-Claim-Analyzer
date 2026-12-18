"""Frame quality and optional face and upper-body measurements. Landmarks stay transient.

Face and pose measurements need MediaPipe and local Face Landmarker and Pose Landmarker models
(run backend/setup_vision.py). Without them, visual quality checks still run and the missing
measurements are reported as unavailable. Only a few numbers per frame leave this module.
"""
import math
from importlib.util import find_spec
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
MODEL = ROOT / ".cache" / "vision" / "face_landmarker.task"
POSE_MODEL = ROOT / ".cache" / "vision" / "pose_landmarker_lite.task"
SHOULDERS, WRISTS = (11, 12), (15, 16)
SEEN = 0.5   # minimum landmark visibility and presence
LOOK = ("eyeLookOutLeft", "eyeLookOutRight", "eyeLookInLeft", "eyeLookInRight",
        "eyeLookUpLeft", "eyeLookUpRight", "eyeLookDownLeft", "eyeLookDownRight")
# Face-mesh indices per eye (person's left, then right): two corners, then two upper and two lower lid points.
EYELIDS = ((362, 263, 385, 387, 380, 373), (33, 133, 160, 158, 144, 153))


def available():
    return find_spec("mediapipe") is not None and MODEL.is_file()


def pose_available():
    return find_spec("mediapipe") is not None and POSE_MODEL.is_file()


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
            min_face_detection_confidence=0.35, min_face_presence_confidence=0.5,
            output_face_blendshapes=True, output_facial_transformation_matrixes=True)
        self.last_multiple = -float("inf")
        self.landmarker = vision.FaceLandmarker.create_from_options(options)
        return self

    def __exit__(self, *exc):
        self.landmarker.close()

    def __call__(self, rgb, seconds):
        image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        found = self.landmarker.detect_for_video(image, int(seconds * 1000))
        row = describe(found, rgb)
        if row["faces"] > 1:
            self.last_multiple = seconds
        if row["faces"] == 1 and (seconds - self.last_multiple <= 1.0 or not usable_face(row)):
            # Preserve framing counts but discard per-person readings during dropouts.
            row = dict(faces=1, box=row["box"], face_brightness=row["face_brightness"], shapes={}, excluded=True)
        return row


def usable_face(row):
    x0, y0, x1, y1 = row["box"]
    return (x1-x0)*(y1-y0) >= .01 and row["face_brightness"] >= 35


def describe(found, rgb):
    """Reduce a landmarker result to a few per-frame numbers. Landmarks are discarded here."""
    faces = len(found.face_landmarks or [])
    if faces != 1:
        return dict(faces=faces)
    points = found.face_landmarks[0]
    xs = [p.x for p in points]
    ys = [p.y for p in points]
    box = [max(0.0, min(xs)), max(0.0, min(ys)), min(1.0, max(xs)), min(1.0, max(ys))]
    shapes = {c.category_name: float(c.score) for c in (found.face_blendshapes or [[]])[0]}
    row = dict(faces=1, box=box, shapes=shapes)
    if len(points) > max(max(e) for e in EYELIDS):
        row["eyes"] = eyelid_opening(points, *rgb.shape[1::-1])
    if found.facial_transformation_matrixes:
        row["yaw"], row["pitch"], row["roll"] = angles(found.facial_transformation_matrixes[0])
    h, w = rgb.shape[:2]
    x0, y0, x1, y1 = int(box[0]*w), int(box[1]*h), max(int(box[2]*w), int(box[0]*w)+1), max(int(box[3]*h), int(box[1]*h)+1)
    row["face_brightness"] = float(luma(rgb[y0:y1, x0:x1].astype(np.float32)).mean())
    return row


def eyelid_opening(points, width, height):
    """Eye aspect ratio per eye: mean lid gap over corner distance, in pixels. Near 0 when closed."""
    def gap(a, b):
        return math.hypot((points[a].x - points[b].x) * width, (points[a].y - points[b].y) * height)
    result = []
    for inner, outer, up1, up2, low1, low2 in EYELIDS:
        span = gap(inner, outer)
        result.append(round((gap(up1, low1) + gap(up2, low2)) / (2 * span), 4) if span > 0 else None)
    return result


def camera_facing(row):
    """Near-camera estimate. Approximate: notes, teleprompters and side cameras confound it."""
    if row.get("faces") != 1 or "yaw" not in row or row.get("eyes_closed"):
        return None
    if not any(k in row["shapes"] for k in LOOK) or min(row["shapes"].get("eyeBlink"+side, 0) for side in ("Left", "Right")) > 0.55:
        return None
    look = max((row["shapes"].get(k, 0.0) for k in LOOK), default=0.0)
    return abs(row["yaw"]) <= 15 and abs(row["pitch"]) <= 15 and look < 0.45


class Poses:
    """Context manager around MediaPipe Pose Landmarker (lite) in video mode."""

    def __enter__(self):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision
        self.mp = mp
        options = vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(POSE_MODEL)),
            running_mode=vision.RunningMode.VIDEO, num_poses=2,
            min_pose_detection_confidence=0.5, min_pose_presence_confidence=0.5, min_tracking_confidence=0.5)
        self.landmarker = vision.PoseLandmarker.create_from_options(options)
        return self

    def __exit__(self, *exc):
        self.landmarker.close()

    def __call__(self, rgb, seconds):
        image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        found = self.landmarker.detect_for_video(image, int(seconds * 1000))
        return describe_pose(found)


def seen(point):
    inside = 0.0 <= point.x <= 1.0 and 0.0 <= point.y <= 1.0
    return inside and (getattr(point, "visibility", 1.0) or 0) >= SEEN and (getattr(point, "presence", 1.0) or 0) >= SEEN


def describe_pose(found):
    """Shoulder position, tilt and wrist positions relative to the shoulders. Landmarks are discarded."""
    people = len(found.pose_landmarks or [])
    if people != 1:
        return dict(people=people)
    points = found.pose_landmarks[0]
    left, right = points[SHOULDERS[0]], points[SHOULDERS[1]]
    if not (seen(left) and seen(right)):
        return dict(people=1, shoulders=False)
    width = math.hypot(left.x - right.x, left.y - right.y)
    if width < 0.03:
        return dict(people=1, shoulders=False)
    mid = ((left.x + right.x) / 2, (left.y + right.y) / 2)
    tilt = math.degrees(math.atan2(left.y - right.y, left.x - right.x))
    tilt = (tilt + 180) % 360 - 180
    if abs(tilt) > 90:
        tilt = tilt - math.copysign(180, tilt)
    wrists = {}
    for name, index in zip(("left", "right"), WRISTS):
        w = points[index]
        if seen(w):
            wrists[name] = ((w.x - mid[0]) / width, (w.y - mid[1]) / width)
    return dict(people=1, shoulders=True, mid=mid, width=width, tilt=tilt, wrists=wrists)
