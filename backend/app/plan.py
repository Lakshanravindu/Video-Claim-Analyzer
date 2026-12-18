"""Local practice plans (section 2.1, step 6). Rules over measurements and the reviewer's own checks.

No model call. Each step names its evidence so the user can see why it was suggested. Pace advice
uses a provisional English range only: Sinhala and mixed speech are never held to a fixed target.
Gaze, gestures and facial movement never produce a step.
"""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import presets

router = APIRouter()
ENGLISH_PACE = (110, 170)   # words per minute; provisional, not validated
FILLER_LIMIT = 4.0          # per minute, English only until Sinhala fillers are validated
MAX_STEPS = 4


class PointState(BaseModel):
    point: str = Field(max_length=300)
    coverage: Literal["answered", "partial", "unaddressed", "unclear"]


class PlanRequest(BaseModel):
    preset: str = Field(default="interview", max_length=40)
    kind: str = Field(default="general", max_length=40)
    language: str = Field(default="auto", max_length=10)
    checklist_reviewed: bool = False
    checklist_met: list[str] = Field(default_factory=list, max_length=12)
    points: list[PointState] = Field(default_factory=list, max_length=12)
    duration_sec: float = Field(default=0, ge=0, le=3600)
    target_seconds: int = Field(default=0, ge=0, le=600)
    speech_available: bool = False
    wpm: float | None = Field(default=None, ge=0, le=600)
    fillers_per_min: float | None = Field(default=None, ge=0, le=200)
    longest_pause_sec: float | None = Field(default=None, ge=0, le=600)
    repetitions: int = Field(default=0, ge=0, le=1000)


def step(focus, exercise, reason):
    return dict(focus=focus, exercise=exercise, reason=reason, source="local")


def build(body: PlanRequest):
    steps = []
    length = body.target_seconds or 60
    gaps = [p.point for p in body.points if p.coverage in ("unaddressed", "partial")]
    if gaps:
        steps.append(step("Answer every part of the question",
                          f"Retry in about {length} seconds and answer: " + "; ".join(gaps[:3]),
                          f"{len(gaps)} requested point{'s' if len(gaps) > 1 else ''} marked partial or unaddressed."))
    items = [label for label, _ in presets.checklist(body.preset, body.kind)]
    missing = [x for x in items if x not in body.checklist_met]
    if body.checklist_reviewed and missing:
        name = presets.PRESETS.get(body.preset, presets.PRESETS["interview"])["name"]
        steps.append(step("Structure", "Write one sentence each for " + ", ".join(missing[:3]) +
                          ", then retry using them as an outline.",
                          f"Your {name.lower()} self-review left {len(missing)} of {len(items)} checklist items open."))
    if body.target_seconds and body.duration_sec:
        if body.duration_sec > body.target_seconds * 1.2:
            steps.append(step("Fit the time", f"Retry in {body.target_seconds} seconds: keep one example and cut the rest.",
                              f"The recording ran {round(body.duration_sec)} s against a {body.target_seconds} s target."))
        elif body.duration_sec < body.target_seconds * 0.5:
            steps.append(step("Add substance", "Add one concrete detail, figure or result to the same answer.",
                              f"The recording used {round(body.duration_sec)} s of a {body.target_seconds} s target."))
    english = body.language == "en"
    if body.speech_available and english and body.fillers_per_min is not None and body.fillers_per_min > FILLER_LIMIT:
        steps.append(step("Pause instead of filling", "Read your opening aloud twice, pausing silently where you would say “um”.",
                          f"{body.fillers_per_min:g} fillers per minute were detected (may be incomplete)."))
    if body.speech_available and english and body.wpm is not None:
        low, high = ENGLISH_PACE
        if body.wpm > high:
            steps.append(step("Slow the key points", "Mark your two most important sentences and pause after each.",
                              f"Pace was {body.wpm:g} words per minute, above the provisional {low}–{high} range."))
        elif body.wpm < low:
            steps.append(step("Keep momentum", "Prepare the first words of each section so you can start them without delay.",
                              f"Pace was {body.wpm:g} words per minute, below the provisional {low}–{high} range."))
    if body.speech_available and body.longest_pause_sec and body.longest_pause_sec > 3:
        steps.append(step("Plan transitions", "Write a short linking phrase between each part of your outline.",
                          f"The longest pause lasted {body.longest_pause_sec:g} s."))
    if body.speech_available and body.repetitions >= 3:
        steps.append(step("Fewer restarts", "Say each sentence once, then continue even if the wording is imperfect.",
                          f"{body.repetitions} repeated words or phrases were detected."))
    if not steps:
        steps.append(step("Build on this attempt", "Answer the follow-up question, or retry with a stricter time target.",
                          "No measured issue stood out. Measurements cannot judge content."))
    return dict(steps=steps[:MAX_STEPS], omitted=max(0, len(steps) - MAX_STEPS),
                note="Suggestions from local measurements and your own checks. They are not a score.")


@router.post("/api/practice/plan")
def plan(body: PlanRequest):
    return build(body)
