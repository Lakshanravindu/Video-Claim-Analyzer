"""Sinhala transcription through OpenAI. Runs only with explicit consent, because the audio leaves this computer.

gpt-transcribe returns text and token log probabilities but no timestamps, and the offline model finds
little or no Sinhala text. So the timing comes from the offline voice detector bundled with faster-whisper:
speech is cut into phrases at short pauses, each phrase is transcribed on its own, and word times inside a
phrase are spread over its voiced parts by word length. Phrase times are measured; word times are estimates.
"""
import io
import math
import os
import wave
from concurrent.futures import ThreadPoolExecutor

import httpx

from . import lang
from .coaching import UNIT
from .media import run, MAX_SECONDS

MODEL = "gpt-transcribe"
USD_PER_MINUTE = 0.0045
RATE = 16000
# Voice detector settings that split continuous speeches at breath pauses (checked on a Sinhala speech).
VAD_THRESHOLD, VAD_SILENCE_MS = 0.6, 120
CHUNK_MIN, CHUNK_MAX = 6.0, 15.0
WORKERS = 4
PROMPTS = {"si": "Sinhala (සිංහල) public speech. Transcribe in Sinhala script.",
           "mixed": "Sinhala (සිංහල) and English public speech. Keep English words in English."}


def allowed(language):
    return language in PROMPTS


def cost_units(seconds):
    return math.ceil(seconds / 60 * USD_PER_MINUTE * UNIT)


def chunks(regions, total):
    """Group voiced regions into phrases of about CHUNK_MIN to CHUNK_MAX seconds, cut at pauses."""
    out, group = [], []
    for a, b in regions:
        # A region longer than CHUNK_MAX is cut evenly; there is no pause to cut at.
        parts = max(1, math.ceil((b - a) / CHUNK_MAX))
        for i in range(parts):
            x, y = a + (b - a) * i / parts, a + (b - a) * (i + 1) / parts
            if group and y - group[0][0] > CHUNK_MAX:
                out.append(group)
                group = []
            group.append((x, y))
            if y - group[0][0] >= CHUNK_MIN:
                out.append(group)
                group = []
    if group:
        out.append(group)
    return [g for g in out if g[-1][1] <= total + 1e-6]


def words_from(text, logprobs, spans):
    """Split the phrase text into words, time them over the voiced spans by length, and give each
    word the probability of its tokens when the tokens spell the text exactly."""
    pieces, at = [], 0
    for raw in text.split():
        start = text.index(raw, at)
        pieces.append((raw, start, start + len(raw)))
        at = start + len(raw)
    if not pieces:
        return []
    probs = [0.0] * len(pieces)
    tokens = logprobs or []
    if tokens and "".join(t["token"] for t in tokens) == text:
        pos = 0
        for t in tokens:
            end = pos + len(t["token"])
            for i, (_, a, b) in enumerate(pieces):
                if a < end and pos < b:
                    probs[i] += t["logprob"]
                    break
            pos = end
        probs = [math.exp(p) for p in probs]
    else:
        probs = [None] * len(pieces)
    voiced = sum(b - a for a, b in spans)
    letters = sum(len(w) for w, _, _ in pieces)
    out, done = [], 0
    for (word, _, _), p in zip(pieces, probs):
        def place(share):
            left = share * voiced
            for a, b in spans:
                if left <= b - a:
                    return a + left
                left -= b - a
            return spans[-1][1]
        start, done = place(done / letters), done + len(word)
        out.append(dict(text=" " + word, start_sec=round(start, 3), end_sec=round(place(done / letters), 3),
                        probability=None if p is None else round(p, 3), language=lang.word_script(word)))
    return out


def sentences(words):
    """Short sentence ranges, as in the offline transcript, so turns can be marked one by one."""
    out, group = [], []
    for w in words:
        group.append(w)
        if w is words[-1] or w["text"].rstrip().endswith((".", "?", "!", "।")):
            out.append(dict(start_sec=group[0]["start_sec"], end_sec=group[-1]["end_sec"],
                            text="".join(x["text"] for x in group).strip(), words=group))
            group = []
    return out


def _wav(samples):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((samples.clip(-1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def _send(client, audio, language):
    r = client.post("https://api.openai.com/v1/audio/transcriptions",
                    headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]},
                    data={"model": MODEL, "prompt": PROMPTS[language], "response_format": "json",
                          "include[]": "logprobs"},
                    files={"file": ("phrase.wav", audio, "audio/wav")})
    r.raise_for_status()
    body = r.json()
    return body.get("text") or "", body.get("logprobs") or [], (body.get("usage") or {}).get("seconds")


def transcribe(path, cancel, language, duration, on_segment=lambda s: None):
    """Returns (segments, billed seconds). Raises on any failed phrase so the caller can fall back."""
    from faster_whisper.audio import decode_audio
    from faster_whisper.vad import get_speech_timestamps, VadOptions

    wav = path.with_name("cloud.wav")
    run(["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-i", str(path), "-map", "0:a:0",
         "-t", str(MAX_SECONDS), "-ac", "1", "-ar", str(RATE), str(wav)], cancel)
    audio = decode_audio(str(wav), sampling_rate=RATE)
    found = get_speech_timestamps(audio, VadOptions(threshold=VAD_THRESHOLD, min_silence_duration_ms=VAD_SILENCE_MS))
    regions = [(t["start"] / RATE, min(t["end"] / RATE, duration)) for t in found if t["start"] / RATE < duration]
    groups = chunks(regions, duration)
    segments, billed = [], 0.0
    with httpx.Client(timeout=120, trust_env=False) as client, ThreadPoolExecutor(WORKERS) as pool:
        jobs = [pool.submit(_send, client, _wav(audio[int(g[0][0] * RATE):int(g[-1][1] * RATE)]), language)
                for g in groups]
        for g, job in zip(groups, jobs):
            if cancel.is_set():
                for j in jobs:
                    j.cancel()
                raise InterruptedError
            text, logprobs, seconds = job.result()
            billed += seconds if seconds is not None else g[-1][1] - g[0][0]
            for seg in sentences(words_from(text.strip(), logprobs if text == text.strip() else None, g)):
                segments.append(seg)
                on_segment(seg)
    return segments, billed
