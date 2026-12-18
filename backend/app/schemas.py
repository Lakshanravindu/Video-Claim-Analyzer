"""Canonical report schema v1.1 (section 9.1). The browser builds exports; the server validates them.

Models forbid unknown fields, so private notes, access tokens, raw media or landmarks cannot ride
along in an export or an imported report. Client types are generated from this module
(`python backend/gen_types.py`).
"""
from typing import Annotated, Literal, Union

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, field_validator, model_validator

from .search import safe_link

SCHEMA_VERSION = "1.1"
Number = Annotated[float, Field(allow_inf_nan=False)]
Text = Annotated[str, Field(max_length=20000)]
Short = Annotated[str, Field(max_length=2000)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Span(Model):
    start_sec: Number = Field(ge=0)
    end_sec: Number = Field(ge=0)

    @model_validator(mode="after")
    def ordered(self):
        if self.end_sec < self.start_sec:
            raise ValueError("Span ends before it starts.")
        return self


class Translation(Model):
    """A translation kept beside the original wording, never in place of it (section 3)."""
    text: Text = Field(min_length=1)
    language: Literal["en", "si"]
    by: Literal["user", "astra"]
    reviewed: bool


class Word(Span):
    text: Short
    language: Short
    approximate: bool


class Segment(Span):
    speaker: Short | None
    original: Text
    reviewed: Text
    words: list[Word] = Field(max_length=5000)


class Measure(Span):
    metric: Short
    value: Number | None
    unit: Short
    baseline: Number | None
    coverage: Number = Field(ge=0, le=1)
    warnings: list[Short] = Field(max_length=20)


class Evidence(Model):
    title: Short
    publisher: Short
    url: Short
    published: Short | None
    retrieved_at: Short
    locator: Short
    preview: Short
    language: Short
    stance: Literal["supports", "conflicts", "context"]
    limitations: list[Short] = Field(max_length=10)

    @field_validator("url")
    @classmethod
    def safe(cls, value):
        if not safe_link(value):
            raise ValueError("Sources must be public https links.")
        return value


Verdict = Literal["supported", "contradicted", "partially_supported", "missing_context", "outdated", "unverifiable"]


class Claim(Model):
    id: Short
    occurrences: list[Span] = Field(max_length=120)
    quote: Text
    context: Text
    proposition: Short
    as_of: Short | None
    jurisdiction: Short | None
    status: Literal["checked", "pending", "skipped", "failed", "outside_scope"]
    verdict: Verdict | None
    explanation: Text
    sources: list[Evidence] = Field(max_length=20)
    evidence_strength: Literal["high", "medium", "low"] | None
    strength_reason: Short
    calculations: list[Short] = Field(max_length=20)
    translation: Translation | None = None

    @model_validator(mode="after")
    def rules(self):
        if self.status != "checked" and self.verdict is not None:
            raise ValueError("Only checked claims have verdicts.")
        if self.status == "checked" and self.verdict is None:
            raise ValueError("A checked claim needs a verdict.")
        if self.verdict not in (None, "unverifiable") and not self.sources:
            raise ValueError("Every substantive verdict needs a cited source.")
        return self


class Comparison(Model):
    first: Text
    second: Text
    spans: list[Span] = Field(max_length=4)
    sources: list[Evidence] = Field(max_length=10)
    scope_differences: list[Short] = Field(max_length=10)
    explanation: Text
    category: Literal["changed_policy", "changed_circumstances", "differing_definitions",
                      "unresolved", "consistent"] | None = None


class Feedback(Span):
    observation: Text
    impact: Text
    alternative: Text
    exercise: Text


class Rating(Model):
    dimension: Short
    weight: Number = Field(ge=0, le=100)
    rating: int | None = Field(ge=0, le=4)
    reason: Short
    examples: list[Span] = Field(max_length=10)


class Coaching(Model):
    question: Text
    preset: Short
    rubric_version: Short
    ratings: list[Rating] = Field(max_length=12)
    score: Number | None = Field(ge=0, le=100)
    rated_weight: Number = Field(ge=0, le=100)
    strengths: list[Feedback] = Field(max_length=3)
    improvements: list[Feedback] = Field(max_length=3)
    rewrite: Text
    plan: list[Short] = Field(max_length=10)
    follow_up: Text


class AnswerPoint(Model):
    question: Span | Text
    point: Short
    evidence: list[Span] = Field(max_length=20)
    coverage: Literal["answered", "partial", "unaddressed", "unclear"]
    explanation: Text

    @model_validator(mode="after")
    def cited(self):
        if self.coverage in ("answered", "partial") and not self.evidence:
            raise ValueError("Answered or partial points cite the answer span.")
        return self


class CrossCheck(Span):
    tracks: list[Literal["audio", "video"]] = Field(max_length=2)
    original: Text
    suggested: Text
    reason: Text
    review: Literal["pending", "accepted", "rejected", "unclear"]


class VisualCheck(Model):
    claim_id: Short
    frame_sec: Number = Field(ge=0)
    labels: list[Short]
    values: list[Short]
    units: Short
    period: Short
    calculation: Short
    match: Literal["consistent", "conflict", "inconclusive"]


class SpeakerQuote(Span):
    speaker: Short
    original: Text
    language: Short
    context: Text
    event_time: Short | None
    confirmed: Literal[True]
    translation: Translation | None = None


class ProfileMoment(Span):
    label: Short
    detail: Short


class MovementSummary(Model):
    label: Short
    median: Number = Field(ge=0, le=1)
    peak: Number = Field(ge=0, le=1)
    count: int = Field(ge=0)
    active_sec: Number = Field(ge=0)
    speech: Number | None = Field(ge=0, le=1)
    gap: Number | None = Field(ge=0, le=1)


class AiScores(Model):
    eye_contact: int | None = Field(ge=0, le=100)
    body_language: int | None = Field(ge=0, le=100)
    voice: int | None = Field(ge=0, le=100)
    content: int | None = Field(ge=0, le=100)


class ProfileSnapshot(Model):
    mode: Literal["political", "practice"]
    generated_at: Short
    version: Short
    language: Short
    duration: Number = Field(gt=0, le=3600)
    pace: Number | None = Field(ge=0)
    camera: Number | None = Field(ge=0, le=1)
    pauses_min: Number | None = Field(ge=0)
    score: Number | None = Field(ge=0, le=100)
    basis: Short
    scope: Short
    rated_weight: int = Field(ge=0, le=100)
    # AI report card scores, so progress can be compared across attempts without the transcript.
    ai_overall: int | None = Field(default=None, ge=0, le=100)
    ai_categories: AiScores | None = None


class CommunicationProfile(Model):
    speaker: Short
    snapshot: ProfileSnapshot
    observations: list[Short] = Field(max_length=12)
    strengths: list[Short] = Field(max_length=6)
    review: list[Short] = Field(max_length=8)
    moments: list[ProfileMoment] = Field(max_length=12)
    movements: list[MovementSummary] = Field(max_length=20)
    earlier: list[ProfileSnapshot] = Field(max_length=5, default_factory=list)


class Base(Model):
    profile: CommunicationProfile | None = None
    schema_version: Literal["1.1"]
    measurement_version: Short
    generated_at: Short
    duration_sec: Number = Field(gt=0, le=3600)
    tier: Literal["free", "standard", "advanced"]
    answer_points: list[AnswerPoint] = Field(max_length=40)
    cross_checks: list[CrossCheck] = Field(max_length=40)
    visual_checks: list[VisualCheck] = Field(max_length=40)
    skipped_checks: list[Short] = Field(max_length=40)
    languages: list[Short] = Field(max_length=5)
    transcript: list[Segment] = Field(max_length=500)
    transcript_omitted: bool
    warnings: list[Short] = Field(max_length=40)
    quality: list[Measure] = Field(max_length=60)
    metrics: list[Measure] = Field(max_length=200)
    changes: list[Measure] = Field(max_length=200)
    methodology: list[Short] = Field(max_length=30)
    limitations: list[Short] = Field(max_length=30)

    @model_validator(mode="after")
    def within(self):
        if self.profile:
            snap = self.profile.snapshot
            if (snap.mode != self.mode or snap.duration != self.duration_sec or
                    snap.version != self.measurement_version or snap.generated_at != self.generated_at):
                raise ValueError("Profile does not match the recording.")
            if any(m.active_sec > self.duration_sec + .5 or m.peak < m.median for m in self.profile.movements):
                raise ValueError("Invalid movement duration or peak.")
        limit = self.duration_sec + 0.5
        def walk(value):
            if isinstance(value, Span):
                if value.end_sec > limit:
                    raise ValueError(f"A time range ends at {value.end_sec:.1f} s, after the {self.duration_sec:.1f} s recording.")
            if isinstance(value, BaseModel):
                for name in type(value).model_fields:
                    walk(getattr(value, name))
            elif isinstance(value, list):
                for item in value:
                    walk(item)
        walk(self)
        return self


Category = Literal["eye_contact", "body_language", "voice", "content"]


class CardScore(Model):
    key: Category
    score: int | None = Field(ge=0, le=100)
    summary: Text


class CardSegment(Span):
    segment: int = Field(ge=0)
    eye_contact: int | None = Field(ge=0, le=100)
    body_language: int | None = Field(ge=0, le=100)
    voice: int | None = Field(ge=0, le=100)
    content: int | None = Field(ge=0, le=100)


class CardItem(Span):
    category: Category
    kind: Short
    label: Short
    text: Text
    note: Text
    tip: Text


class Scorecard(Model):
    """Interview report card from Astra, scored from measurements and transcript text only."""
    overall: int | None = Field(ge=0, le=100)
    clarity: int | None = Field(default=None, ge=0, le=100)
    rated_weight: int | None = Field(default=None, ge=0, le=100)
    categories: list[CardScore] = Field(max_length=4)
    segments: list[CardSegment] = Field(max_length=500)
    good: list[CardItem] = Field(max_length=5)
    fix: list[CardItem] = Field(max_length=6)
    dropped: int = Field(ge=0)


class PlanStep(Model):
    focus: Short
    exercise: Short
    reason: Short
    source: Literal["local", "astra"]


class PracticeReport(Base):
    mode: Literal["practice"]
    coaching: Coaching | None
    scorecard: Scorecard | None = None
    question: Text
    # Checklist items the speaker ticked in their self-review (STAR for behavioral interviews).
    star_checklist: list[Short] = Field(default_factory=list, max_length=12)
    preset: Short | None = None
    practice_plan: list[PlanStep] = Field(default_factory=list, max_length=8)


class PoliticalReport(Base):
    mode: Literal["political"]
    claims: list[Claim] = Field(max_length=20)
    scorecard: Scorecard | None = None
    comparisons: list[Comparison] = Field(max_length=20)
    speaker_quotes: list[SpeakerQuote] = Field(max_length=40)


Report = Annotated[Union[PracticeReport, PoliticalReport], Field(discriminator="mode")]
ReportAdapter = TypeAdapter(Report)

router = APIRouter()


def validate(data):
    if not isinstance(data, dict):
        raise HTTPException(422, "Choose a SpeakLens JSON report.")
    version = data.get("schema_version")
    if version != SCHEMA_VERSION:
        raise HTTPException(422, f"Unsupported report version {str(version)[:12]!r}. This app reads {SCHEMA_VERSION}.")
    try:
        return ReportAdapter.validate_python(data)
    except ValidationError as exc:
        problems = []
        for err in exc.errors(include_url=False, include_input=False)[:8]:
            where = ".".join(str(p) for p in err["loc"] if not isinstance(p, int) and p not in ("practice", "political"))
            message = "unexpected field" if err["type"] == "extra_forbidden" else err["msg"]
            problems.append(f"{where or 'report'}: {message}")
        raise HTTPException(422, "Report failed validation · " + "; ".join(problems)) from None


@router.post("/api/reports/validate")
async def check(request: Request):
    try:
        data = await request.json()
    except ValueError:
        raise HTTPException(422, "The file is not valid JSON.") from None
    report = validate(data)
    return ReportAdapter.dump_python(report, mode="json")
