"""Offline transcription. No model downloads or remote inference during a job."""
import os
from importlib.util import find_spec
from pathlib import Path

from .media import run, MAX_SECONDS
from . import lang

ROOT = Path(__file__).resolve().parents[2]
MODEL = ROOT / ".cache" / ("whisper-" + os.getenv("TRANSCRIPTION_MODEL", "base"))


def available():
    return (find_spec("faster_whisper") is not None and
            all((MODEL / name).is_file() for name in ("tokenizer.json", "model.bin", "config.json"))
            and (MODEL / ".ready").exists())


PARTIAL_LIMIT = 400


def partial(segment):
    """What the browser shows while the rest is still transcribing: the text, its time and hard fillers."""
    fillers = [dict(text=w["text"].strip(" ,.?!"), start_sec=w["start_sec"]) for w in segment["words"]
               if _re.sub(r"[^\w\u0D80-\u0DFF]", "", w["text"].lower()) in FILLERS]
    return dict(start_sec=segment["start_sec"], end_sec=segment["end_sec"], text=segment["text"][:600], fillers=fillers)


def transcribe(path, cancel, language, duration, on_segment=lambda s: None):
    if not available():
        return [], "Offline speech model unavailable. Enter your answer manually."
    from faster_whisper import WhisperModel

    wav = path.with_name("answer.wav")
    run(["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-i", str(path), "-map", "0:a:0",
         "-t", str(MAX_SECONDS), "-ac", "1", "-ar", "16000", str(wav)], cancel)
    model = WhisperModel(str(MODEL), device="cpu", compute_type="int8",
                         cpu_threads=2, local_files_only=True)
    # Mixed Sinhala-English speech detects the language per segment instead of once per clip.
    segments, _ = model.transcribe(str(wav), language=language if language in ("en", "si") else None,
                                   multilingual=language == "mixed",
                                   beam_size=1, word_timestamps=True, vad_filter=True,
                                   condition_on_previous_text=False)
    result = []
    for part in segments:
        if cancel.is_set():
            raise InterruptedError
        start, end = max(0, part.start), min(duration, part.end)
        if not part.text.strip() or end <= start:
            continue
        words = [dict(text=w.word, start_sec=round(float(w.start), 3), end_sec=round(float(w.end), 3),
                      probability=round(float(w.probability), 3), language=lang.word_script(w.word))
                 for w in part.words or [] if 0 <= w.start < w.end <= duration]
        # Short sentence ranges let the user omit irrelevant or sensitive passages.
        if words and len(words)==len(part.words):
            group = []
            for word in words:
                group.append(word)
                if (word is words[-1] or word["text"].rstrip().endswith((".", "?", "!", "।"))
                        or word["end_sec"] - group[0]["start_sec"] >= 15):
                    result.append(dict(start_sec=group[0]["start_sec"], end_sec=word["end_sec"],
                                       text="".join(w["text"] for w in group).strip(), words=group))
                    on_segment(result[-1])
                    group = []
        else:
            result.append(dict(start_sec=round(float(start), 3), end_sec=round(float(end), 3),
                               text=part.text.strip(), words=words))
            on_segment(result[-1])
    return result, "" if result else "No clear speech detected. Enter your answer manually."


# ---- Speech metrics from word timestamps (section 5.1) ----
import re as _re

PAUSE = 0.7
WINDOW, STRIDE = 15.0, 5.0
FILLERS = {"um", "uh", "uhm", "umm", "erm", "er", "hmm", "mm", "ah",
           # Sinhala hesitation sounds as the recognizer writes them. Unvalidated.
           "අ", "ඈ", "ම්", "ම්ම්", "හ්ම්", "අම්"}
# Words that are fillers only when set off by a pause or comma, never in ordinary grammar.
SOFT_FILLERS = {"like", "මේ", "ඉතින්", "ඉතිං", "අර", "ආ", "ඔය", "ඒකියන්නේ"}
PHRASES = [("you", "know"), ("ඒ", "කියන්නේ"), ("ඒ", "කියන්නෙ")]


def token(text):
    return _re.sub(r"[^\w\u0d80-\u0dff']", "", text.casefold().replace("\u200d", ""))


def words_of(segments):
    rows = []
    for seg in segments:
        for w in seg.get("words") or []:
            if token(w["text"]):
                rows.append(dict(text=w["text"].strip(), key=token(w["text"]),
                                 start_sec=float(w["start_sec"]), end_sec=float(w["end_sec"])))
    rows.sort(key=lambda w: w["start_sec"])
    return rows


def bounded(words, i, j):
    """A soft filler counts only when set off by a pause or a comma, not in ordinary grammar."""
    before = i == 0 or words[i]["start_sec"] - words[i-1]["end_sec"] >= 0.3 or words[i-1]["text"].endswith(",")
    after = (j + 1 >= len(words) or words[j+1]["start_sec"] - words[j]["end_sec"] >= 0.3
             or words[j]["text"].endswith(","))
    return before and after


def pauses_from(spans, duration):
    gaps = [dict(start_sec=round(a["end_sec"], 2), end_sec=round(b["start_sec"], 2))
            for a, b in zip(spans, spans[1:]) if b["start_sec"] - a["end_sec"] > PAUSE]
    lengths = [g["end_sec"] - g["start_sec"] for g in gaps]
    return dict(items=gaps, count=len(gaps),
                mean_sec=round(sum(lengths) / len(lengths), 2) if lengths else None,
                longest_sec=round(max(lengths), 2) if lengths else None,
                total_sec=round(sum(lengths), 2),
                leading_sec=round(spans[0]["start_sec"], 2) if spans else None,
                trailing_sec=round(max(0.0, duration - spans[-1]["end_sec"]), 2) if spans else None)


def measure(segments, duration, language, activity):
    words = words_of(segments)
    mix = lang.mix(segments)
    spoken = (language if language in ("en", "si", "mixed") else
              "mixed" if mix["words"] and 0.15 <= (mix["sinhala_share"] or 0) <= 0.85 else
              "si" if (mix["sinhala_share"] or 0) > 0.85 else "en")
    out = dict(count_method="Recognizer word tokens" + ("" if spoken == "en" else
                    ". Sinhala words join suffixes, so syllables per minute are shown too (approximate)"),
               words=len(words), language=spoken, mix=mix, validated=lang.VALIDATION[spoken])
    if len(words) < 3:
        out.update(available=False, reason="Word timestamps unavailable. Pace, fillers and repetition need the offline speech model.",
                   pauses=pauses_from(activity, duration) if activity else None,
                   pause_source="sound level")
        return out
    first, last = words[0]["start_sec"], words[-1]["end_sec"]
    elapsed = max(last - first, 1e-6)
    spans = []
    for w in words:
        if spans and w["start_sec"] - spans[-1]["end_sec"] <= 0.25:
            spans[-1]["end_sec"] = max(spans[-1]["end_sec"], w["end_sec"])
        else:
            spans.append(dict(start_sec=w["start_sec"], end_sec=w["end_sec"]))
    voiced = sum(s["end_sec"] - s["start_sec"] for s in spans)
    fillers = []
    i = 0
    while i < len(words):
        w = words[i]
        pair = (w["key"], words[i+1]["key"]) if i + 1 < len(words) else None
        if pair in PHRASES and bounded(words, i, i + 1):
            fillers.append(dict(text=w["text"] + " " + words[i+1]["text"], start_sec=w["start_sec"],
                                end_sec=words[i+1]["end_sec"]))
            i += 2
            continue
        if w["key"] in FILLERS or (w["key"] in SOFT_FILLERS and bounded(words, i, i)):
            fillers.append(dict(text=w["text"], start_sec=w["start_sec"], end_sec=w["end_sec"]))
        i += 1
    repeats = []
    for i in range(1, len(words)):
        a, b = words[i-1], words[i]
        if a["key"] == b["key"] and not a["key"].isdigit() and a["key"] not in FILLERS:
            repeats.append(dict(text=a["text"] + " " + b["text"], start_sec=a["start_sec"], end_sec=b["end_sec"]))
    for i in range(3, len(words)):
        if (words[i-3]["key"], words[i-2]["key"]) == (words[i-1]["key"], words[i]["key"]) and words[i-3]["key"] != words[i-2]["key"]:
            repeats.append(dict(text=" ".join(w["text"] for w in words[i-3:i+1]),
                                start_sec=words[i-3]["start_sec"], end_sec=words[i]["end_sec"]))
    windows = []
    start = first
    while start < last:
        end = min(start + WINDOW, last)
        inside = [w for w in words if start <= (w["start_sec"] + w["end_sec"]) / 2 < end]
        span = end - start
        windows.append(dict(start_sec=round(start, 2), end_sec=round(end, 2),
                            value=round(len(inside) / span * 60, 1) if span >= 5 else None,
                            coverage=round(min(1.0, span / WINDOW), 2)))
        if end >= last:
            break
        start += STRIDE
    minutes = elapsed / 60
    sinhala = sum(lang.syllables(w["text"]) for w in words)
    if spoken != "en" and sinhala:
        out.update(syllables=sinhala, syllables_per_min=round(sinhala / minutes, 1),
                   syllable_method="Sinhala independent vowels and consonants without al-lakuna (්). English words are not counted.")
    for f in fillers:
        f["language"] = lang.word_script(f["text"])
    out.update(available=True, first_word_sec=round(first, 2), last_word_sec=round(last, 2),
               wpm=round(len(words) / minutes, 1),
               active_wpm=round(len(words) / (voiced / 60), 1) if voiced > 1 else None,
               speech_ratio=round(voiced / elapsed, 3),
               pauses=pauses_from(spans, duration), pause_source="word timestamps",
               fillers=fillers, fillers_per_min=round(len(fillers) / minutes, 2) if minutes >= 0.25 else None,
               fillers_incomplete=True, repetitions=repeats, pace_windows=windows)
    return out
