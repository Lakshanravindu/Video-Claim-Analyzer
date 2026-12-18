import subprocess
import time
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.app import audio, changes, main, pipeline, speech, vision


def words(*items):
    """items: (text, start, end)"""
    return [dict(start_sec=items[0][1], end_sec=items[-1][2], text="",
                 words=[dict(text=t, start_sec=a, end_sec=b) for t, a, b in items])]


def test_speech_metrics_fillers_pauses_repetition():
    seg = words(("I", 0, .2), ("um", .3, .5), ("I", .6, .7), ("I", .75, .9), ("like", 1.0, 1.2), ("it.", 1.25, 1.5),
                ("Like,", 2.6, 2.8), ("you", 2.9, 3.0), ("know", 3.05, 3.2), ("I", 3.6, 3.7), ("think", 3.75, 3.9),
                ("I", 3.95, 4.0), ("think", 4.05, 4.2), ("so.", 4.25, 4.5))
    m = speech.measure(seg, 6, "en", [])
    assert m["available"] and m["words"] == 14
    assert [f["text"] for f in m["fillers"]] == ["um", "Like,", "you know"]
    assert {r["text"] for r in m["repetitions"]} >= {"I I", "I think I think"}
    assert m["pauses"]["count"] == 1 and m["pauses"]["longest_sec"] == pytest.approx(1.1)
    assert m["pauses"]["trailing_sec"] == pytest.approx(1.5)
    assert m["wpm"] == pytest.approx(14 / 4.5 * 60, abs=.2) and m["fillers_incomplete"]


def test_sinhala_filler_needs_a_pause():
    seg = words(("මේ", 0, .2), ("පොත", .25, .5), ("හොඳයි", .55, .9), ("ඉතින්", 1.5, 1.8), ("අපි", 2.3, 2.5), ("ගියා", 2.55, 2.9))
    m = speech.measure(seg, 3, "si", [])
    assert [f["text"] for f in m["fillers"]] == ["ඉතින්"] and "approximate" in m["count_method"]


def test_no_words_is_unavailable_not_zero():
    m = speech.measure([], 10, "en", [dict(start_sec=0, end_sec=2), dict(start_sec=3, end_sec=5)])
    assert not m["available"] and "wpm" not in m and m["pauses"]["count"] == 1


def tone(hz, seconds, amp=.3):
    t = np.arange(int(seconds * audio.RATE)) / audio.RATE
    return (amp * np.sin(2 * np.pi * hz * t)).astype(np.float32)


def test_audio_pitch_level_and_clipping():
    x = np.concatenate([tone(200, 2), np.zeros(audio.RATE), tone(200, 2)])
    a = audio.measure(x + np.random.default_rng(0).normal(0, 1e-3, len(x)).astype(np.float32), 5)
    assert a["pitch_median_hz"] == pytest.approx(200, abs=3)
    assert a["speech_level_db"] == pytest.approx(-13.5, abs=1) and a["clipped_fraction"] == 0
    assert len(a["activity"]) == 2 and a["snr_db"] > 40
    loud = audio.measure(np.clip(tone(200, 3, 2), -1, 1), 3)
    assert loud["clipped_fraction"] > .01
    silent = audio.measure(np.concatenate([tone(150, 2), np.zeros(audio.RATE)]), 3)
    assert silent["snr_db"] is None
    assert audio.measure(np.zeros(100, np.float32), 1)["available"] is False


def rows(values, coverage=1.0):
    return [dict(start_sec=i * 5.0, end_sec=i * 5.0 + 15, value=v, coverage=coverage) for i, v in enumerate(values)]


def test_change_detection_uses_own_baseline():
    events, note = changes.detect(rows([120, 125, 122, 118, 124, 170, 168, 121]), "pace_wpm", [], 60)
    assert len(events) == 1 and events[0]["direction"] == "higher"
    assert events[0]["start_sec"] == 25 and events[0]["end_sec"] == 45 and events[0]["baseline"] == 123
    assert not note
    assert changes.detect(rows([120, 125, 170]), "pace_wpm", [], 30)[0] == []
    assert "raw values" in changes.detect(rows([120, 125, 170]), "pace_wpm", [], 30)[1]
    assert changes.detect(rows([120, 125, 122, 118, 124, 170], .3), "pace_wpm", [], 40)[0] == []
    # Small changes below the practical minimum are not events, even with a flat baseline.
    assert changes.detect(rows([120, 120, 120, 120, 120, 130]), "pace_wpm", [], 40)[0] == []
    # A cut splits the comparison so neither shot has enough windows.
    assert changes.detect(rows([120, 125, 122, 118, 124, 170, 168, 121]), "pace_wpm", [27], 60)[0] == []


def test_frame_quality_and_faces():
    dark = np.full((90, 160, 3), 20, np.uint8)
    dark[::2] = 30
    q, small = vision.frame_quality(dark)
    assert q["brightness"] < 50 and not q["cut"]
    q2, _ = vision.frame_quality(np.full((90, 160, 3), 230, np.uint8), small)
    assert q2["cut"] and q2["contrast"] < 5
    cat = lambda n, s: SimpleNamespace(category_name=n, score=s)
    pts = [SimpleNamespace(x=x, y=y) for x, y in ((.4, .3), (.6, .3), (.5, .6))]
    found = SimpleNamespace(face_landmarks=[pts], face_blendshapes=[[cat("jawOpen", .2), cat("eyeLookOutLeft", .1)]],
                            facial_transformation_matrixes=[np.eye(4)])
    row = vision.describe(found, np.full((90, 160, 3), 128, np.uint8))
    assert row["faces"] == 1 and row["yaw"] == 0 and "landmarks" not in row and vision.camera_facing(row)
    assert vision.describe(SimpleNamespace(face_landmarks=[pts, pts]), dark) == {"faces": 2}
    assert vision.camera_facing({"faces": 0}) is None


def clip(path, seconds=40):
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=160x120:r=5",
                    "-f", "lavfi", "-i", "aevalsrc=0.3*sin(2*PI*if(lt(t\\,25)\\,150\\,300)*t):s=16000",
                    "-t", str(seconds), "-c:v", "mpeg4", "-c:a", "aac", str(path)], check=True)
    return path.read_bytes()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    monkeypatch.setattr(main.vision, "available", lambda: False)
    with TestClient(main.app) as c:
        yield c
    assert not list(main.TEMP.iterdir())


def run(client, data, payload):
    j = client.post("/api/jobs", data={"mode": "political", "consent": True, **data},
                    files={"file": ("clip.mp4", payload, "video/mp4")}).json()
    url, h = "/api/jobs/" + j["job_id"], {"Authorization": "Bearer " + j["token"]}
    for _ in range(400):
        if client.get(url, headers=h).json()["status"] != "processing":
            break
        time.sleep(.05)
    result = client.get(url + "/results", headers=h).json()
    client.delete(url, headers=h)
    return result["delivery"]


def test_delivery_in_job(client, tmp_path):
    payload = clip(tmp_path / "tone.mp4")
    d = run(client, {}, payload)
    assert d["measurement_version"] == pipeline.VERSION
    pitch = [e for e in d["changes"] if e["metric"] == "pitch_hz"]
    assert pitch and pitch[0]["direction"] == "higher" and pitch[0]["baseline"] == pytest.approx(150, abs=5)
    assert all(e["metric"] != "pace_wpm" for e in d["changes"])
    quality = {q["id"]: q for q in d["quality"]}
    assert quality["face"]["status"] == "unavailable" and quality["sync"]["status"] == "unknown"
    assert d["face"] is None and any("Blink" in s for s in d["skipped"])
    assert not any(k.startswith("_") for k in d["voice"])
    audio_only = run(client, {"visual": "false"}, payload)
    assert "face" not in {q["id"] for q in audio_only["quality"]}
    assert any("audio-only" in s for s in audio_only["skipped"])
