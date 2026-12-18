"""Acoustic measurements on mono 16 kHz PCM. Levels are unnormalized dBFS.

These are observations about the recording and the voice, never about emotion or honesty.
"""
import numpy as np

RATE = 16000
HOP = 320            # 20 ms
WIN = 640            # 40 ms
LOW, HIGH = 75, 400  # Hz search range for fundamental frequency
MIN_VOICED = 50      # frames (1 s) before pitch statistics are shown


def framed(x):
    count = max(0, (len(x) - WIN) // HOP + 1)
    if not count:
        return np.zeros((0, WIN), np.float32)
    index = np.arange(WIN)[None, :] + HOP * np.arange(count)[:, None]
    return x[index]


def pitch_track(frames, level, floor):
    """Normalized autocorrelation pitch per frame. Unvoiced frames are NaN."""
    if not len(frames):
        return np.zeros(0)
    windowed = (frames - frames.mean(axis=1, keepdims=True)) * np.hanning(WIN)
    spectrum = np.fft.rfft(windowed, n=2 * WIN)
    corr = np.fft.irfft(np.abs(spectrum) ** 2)[:, :WIN]
    energy = corr[:, :1]
    corr = np.divide(corr, energy, out=np.zeros_like(corr), where=energy > 0)
    lo, hi = RATE // HIGH, RATE // LOW
    region = corr[:, lo:hi]
    lag = region.argmax(axis=1)
    strength = region[np.arange(len(lag)), lag]
    # Parabolic interpolation around the peak for sub-sample lag.
    left = region[np.arange(len(lag)), np.clip(lag - 1, 0, region.shape[1] - 1)]
    right = region[np.arange(len(lag)), np.clip(lag + 1, 0, region.shape[1] - 1)]
    denom = left - 2 * strength + right
    shift = np.divide(0.5 * (left - right), denom, out=np.zeros_like(denom), where=np.abs(denom) > 1e-9)
    hz = RATE / (lo + lag + np.clip(shift, -0.5, 0.5))
    voiced = (strength > 0.45) & (level > max(-50.0, floor + 10)) & (lag > 0) & (lag < region.shape[1] - 1)
    return np.where(voiced, hz, np.nan)


def bins(times, values, duration, width=0.5, reducer=np.nanmedian):
    out = []
    for start in np.arange(0, duration, width):
        mask = (times >= start) & (times < start + width)
        chunk = values[mask]
        chunk = chunk[np.isfinite(chunk)]
        out.append(round(float(reducer(chunk)), 2) if len(chunk) else None)
    return out


SPEECH_PAD = 0.15    # seconds kept around recognized words when limiting pitch to speech


def measure(x, duration, speech=None):
    """Voice measurements. With speech spans from the recognizer, pitch is measured only inside
    them, so intro music or sound effects between words do not count as the speaker's voice."""
    x = np.asarray(x, np.float32)[: int(duration * RATE) + RATE]
    frames = framed(x)
    if len(frames) < 25:
        return dict(available=False, reason="Too little audio to measure.")
    rms = np.sqrt(np.mean(frames.astype(np.float64) ** 2, axis=1))
    level = np.maximum(20 * np.log10(rms + 1e-10), -100.0)
    times = (np.arange(len(frames)) * HOP + WIN / 2) / RATE
    floor = float(np.percentile(level, 10))
    # Without a quiet section the 10th percentile is speech, not noise: the floor is unknown.
    known = float(np.median(level)) - floor >= 6 or floor <= -90
    gate = max(-55.0, floor + 10) if known else -50.0
    active = level > gate
    hz = pitch_track(frames, level, floor if known else -70.0)
    if speech:
        inside = np.zeros(len(times), bool)
        for start, end in speech:
            inside |= (times >= start - SPEECH_PAD) & (times <= end + SPEECH_PAD)
        hz = np.where(inside, hz, np.nan)
    voiced = np.isfinite(hz)
    clipped = float(np.mean(np.abs(x) >= 0.999)) if len(x) else 0.0
    active_level = level[active]
    speech_db = float(np.median(active_level)) if active.any() else None
    result = dict(
        available=True,
        frame_sec=HOP / RATE,
        noise_floor_db=round(floor, 1) if known else None,
        speech_level_db=None if speech_db is None else round(speech_db, 1),
        level_variation_db=None if active.sum() < MIN_VOICED else round(
            float(np.percentile(active_level, 90) - np.percentile(active_level, 10)), 1),
        # Digital silence has no measurable noise floor.
        snr_db=None if speech_db is None or floor <= -90 or not known else round(speech_db - floor, 1),
        clipped_fraction=round(clipped, 5),
        voiced_sec=round(float(voiced.sum() * HOP / RATE), 2),
        pitch_scope="recognized speech" if speech else "all voiced sound",
        active_sec=round(float(active.sum() * HOP / RATE), 2),
        series=dict(level_db=bins(times, np.where(active, level, np.nan), duration),
                    pitch_hz=bins(times, hz, duration), step_sec=0.5),
    )
    if voiced.sum() >= MIN_VOICED:
        track = hz[voiced]
        median = float(np.median(track))
        semitones = 12 * np.log2(track / median)
        result.update(pitch_median_hz=round(median, 1),
                      pitch_range_hz=[round(float(np.percentile(track, 10)), 1),
                                      round(float(np.percentile(track, 90)), 1)],
                      pitch_variation_st=round(float(np.std(semitones)), 2))
    else:
        result.update(pitch_median_hz=None, pitch_range_hz=None, pitch_variation_st=None)
    result["activity"] = runs(active, times)
    result["_level"], result["_pitch"], result["_times"], result["_active"] = level, hz, times, active
    return result


def runs(mask, times, merge=0.25):
    """Merge active frames into speech-like intervals in seconds."""
    spans = []
    start = None
    step = HOP / RATE
    for flag, t in zip(mask, times):
        if flag and start is None:
            start = t - step / 2
        elif not flag and start is not None:
            spans.append([start, t - step / 2])
            start = None
    if start is not None:
        spans.append([start, float(times[-1]) + step / 2])
    merged = []
    for a, b in spans:
        if merged and a - merged[-1][1] <= merge:
            merged[-1][1] = b
        else:
            merged.append([a, b])
    return [dict(start_sec=round(max(0, a), 2), end_sec=round(b, 2)) for a, b in merged if b - a >= 0.1]
