"""Single-process loopback service for SpeakLens."""
import asyncio
import os
import secrets
import tempfile
import time
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from threading import Event
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / "backend/.env")
from . import advanced, lang, plan, presets, media, search, speech, coaching, facts, claims, pipeline, vision, schemas, coverage, quotes, scorecard, cloud_speech

TTL = int(os.getenv("JOB_TTL_MINUTES", "30")) * 60
TEMP = ROOT / ".cache" / "jobs"


@dataclass
class Job:
    evidence: facts.EvidenceStore = field(default_factory=facts.EvidenceStore)
    ledger: coaching.Ledger = field(default_factory=coaching.Ledger)
    stage: str = "Checking video and sound…"
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    touched: float = field(default_factory=time.monotonic)
    cancelled: Event = field(default_factory=Event)
    status: str = "processing"
    result: dict | None = None
    error: str | None = None
    task: asyncio.Task | None = None
    # Transcript segments so far, so the browser can show words while the analysis runs.
    partial: list = field(default_factory=list)


jobs: dict[str, Job] = {}


def expire():
    for key, job in list(jobs.items()):
        if not job.ledger.running and time.monotonic() - job.touched > TTL:
            jobs.pop(key).cancelled.set()


async def cleanup():
    while True:
        await asyncio.sleep(30)
        expire()


@asynccontextmanager
async def lifespan(app):
    TEMP.mkdir(exist_ok=True, parents=True)
    # Only remove known upload artifacts from abandoned jobs in our own folder.
    for old in TEMP.glob("clip-*/*"):
        if old.name not in {"input","answer.wav","indexed.webm"}:
            continue
        if not old.parent.is_symlink() and old.resolve().is_relative_to(TEMP.resolve()):
            with suppress(OSError):
                old.unlink()
                old.parent.rmdir()
    sweep = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        sweep.cancel()
        with suppress(asyncio.CancelledError):
            await sweep
        pending = list(jobs.values())
        for job in pending:
            job.cancelled.set()
        await asyncio.gather(*(j.task for j in pending if j.task), return_exceptions=True)
        jobs.clear()


app = FastAPI(title="SpeakLens AI", lifespan=lifespan)
app.include_router(search.router)
app.include_router(schemas.router)
app.include_router(coverage.router)
app.include_router(presets.router)
app.include_router(plan.router)
app.include_router(advanced.router)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.method == "POST":
        origin = request.headers.get("origin")
        if origin and origin not in {str(request.base_url).rstrip("/"),
                                     "http://localhost:5173", "http://127.0.0.1:5173",
                                     os.getenv("ALLOWED_ORIGIN")}:
            return JSONResponse({"detail": "Origin not allowed."}, 403)
        size = request.headers.get("content-length", "")
        if not size.isdigit() or "transfer-encoding" in request.headers:
            return JSONResponse({"detail": "Content length required."}, 411)
        if int(size) > media.MAX_BYTES + 65536:
            return JSONResponse({"detail": "File exceeds upload limit."}, 413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    return {"status":"ok", "max_seconds":media.MAX_SECONDS, "max_bytes":media.MAX_BYTES,
            "speech":speech.available(), "astra":coaching.configured(),
            "max_cents":coaching.MAX_CENTS, "phase":8, "pose":vision.pose_available(), "vision":vision.available(), "schema_version":schemas.SCHEMA_VERSION,
            "languages":list(lang.LANGUAGES), "validation":lang.VALIDATION}


async def process(job, folder, path, mode, question, tier, profile, transcript, visual=True, cloud=False):
    try:
        with folder:
            stats = await asyncio.to_thread(media.inspect_video, path, job.cancelled)
            segments, warning = [], ""
            share = lambda seg: len(job.partial) < speech.PARTIAL_LIMIT and job.partial.append(speech.partial(seg))
            transcription = dict(source="local", model=speech.MODEL.name, cost_usd=0.0, approximate_word_times=False)
            if transcript and cloud and not job.cancelled.is_set():
                if job.ledger.spent + cloud_speech.cost_units(stats["duration_sec"]) > coaching.MAX_CENTS * coaching.UNIT // 100:
                    warning = "OpenAI transcription would pass the spending limit. Used the offline model instead."
                else:
                    job.stage = "Transcribing with OpenAI…"
                    try:
                        segments, seconds = await asyncio.to_thread(
                            cloud_speech.transcribe, path, job.cancelled, profile["language"], stats["duration_sec"], share)
                        cost = cloud_speech.cost_units(seconds)
                        job.ledger.spent += cost
                        transcription = dict(source="openai", model=cloud_speech.MODEL, cost_usd=cost / coaching.UNIT,
                                             approximate_word_times=True)
                    except InterruptedError:
                        raise
                    except Exception:
                        segments, job.partial[:] = [], []
                        warning = "OpenAI transcription failed. Used the offline model instead."
            if transcript and not segments and not job.cancelled.is_set():
                job.stage = "Transcribing speech on this computer…"
                try:
                    segments, local_warning = await asyncio.to_thread(
                        speech.transcribe, path, job.cancelled, profile["language"], stats["duration_sec"], share)
                    warning = " ".join(x for x in (warning, local_warning) if x)
                except Exception:
                    warning = "Local transcription failed. Enter your answer manually."
            delivery = None
            if not job.cancelled.is_set():
                def progress(stage):
                    job.stage = stage
                try:
                    delivery = await asyncio.to_thread(pipeline.measure, path, stats, segments, job.cancelled,
                                                       visual, profile["language"], progress)
                except InterruptedError:
                    raise
                except Exception:
                    delivery = dict(measurement_version=pipeline.VERSION, error="Delivery measurement failed.")
        if job.cancelled.is_set():
            raise InterruptedError
        spoken = ((delivery or {}).get("speech") or {}).get("language") or profile["language"]
        job.result = dict(mode=mode, tier=tier, question=question, profile=profile,
                          segments=segments, warning=warning, delivery=delivery, transcription=transcription,
                          language_review=dict(language=spoken, mix=lang.mix(segments), flags=lang.flags(segments),
                                               validation=lang.VALIDATION.get(spoken, {}),
                                               low_confidence=lang.LOW_CONFIDENCE), **stats)
        job.status = "done"
    except ValueError as exc:
        job.error = str(exc) if type(exc) is ValueError else "Unreadable media."
        job.status = "failed"
    except InterruptedError:
        job.status, job.error = "cancelled", "Cancelled."
    except Exception:
        job.status, job.error = "failed", "Local processing failed."
    finally:
        job.touched = time.monotonic()


@app.post("/api/jobs", status_code=202)
async def upload(file: UploadFile, consent: bool = Form(...),
                 mode: Literal["practice", "political"] = Form(...),
                 tier: Literal["free","standard","advanced"] = Form("free"),
                 question: str = Form("",max_length=1000), transcript: bool = Form(False),
                 role: str = Form("",max_length=120), level: str = Form("",max_length=40),
                 kind: Literal["general","behavioral","technical"] = Form("general"),
                 preset: Literal[tuple(presets.PRESETS)] = Form("interview"),
                 target: int = Form(0,ge=0,le=300),
                 language: Literal["auto","en","si","mixed"] = Form("auto"),
                 reply_language: Literal["auto","en","si"] = Form("auto"), visual: bool = Form(True),
                 cloud_transcript: bool = Form(False)):
    expire()
    if cloud_transcript and not (mode == "political" and tier != "free" and transcript
                                 and cloud_speech.allowed(language) and coaching.configured()):
        raise HTTPException(422, "OpenAI transcription needs a political statement in Standard or Advanced, "
                                 "Sinhala or mixed speech, and a configured key.")
    if tier != "free" and mode=="practice" and not question.strip():
        raise HTTPException(422, "Standard and Advanced coaching require a question or prompt.")
    profile = dict(role=role, level=level, kind=kind, preset=preset, target_seconds=target, language=language,
                   reply_language=reply_language)
    if not consent:
        raise HTTPException(422, "Permission is required.")
    if Path(file.filename or "").suffix.lower() not in {".mov", ".mp4", ".webm"}:
        raise HTTPException(415, "Choose an MP4, MOV or WebM file.")
    if not file.size or file.size > media.MAX_BYTES:
        raise HTTPException(413, "File is empty or exceeds the upload limit.")
    if len(jobs) >= 20 or any(j.status == "processing" for j in jobs.values()):
        raise HTTPException(429, "Local processor busy. Please retry shortly.")
    key, job = secrets.token_urlsafe(24), Job()
    if tier == "advanced":
        # Coaching or extraction, verification and up to three approved excerpt reads.
        job.ledger.max_calls = advanced_calls()
    jobs[key] = job
    folder = None
    try:
        folder = tempfile.TemporaryDirectory(prefix="clip-", dir=TEMP)
        path = Path(folder.name) / "input"
        with path.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                out.write(chunk)
        job.task = asyncio.create_task(process(job, folder, path, mode, question, tier, profile, transcript, visual,
                                               cloud_transcript))
    except BaseException:
        jobs.pop(key, None)
        if folder:
            folder.cleanup()
        raise
    return {"job_id": key, "token": job.token, "expires_in": TTL}


def authorized(key, request):
    expire()
    job = jobs.get(key)
    if not job or not secrets.compare_digest(request.headers.get("authorization", "").encode(),
                                             ("Bearer " + job.token).encode()):
        raise HTTPException(404, "Job unavailable.")
    job.touched = time.monotonic()
    return job


@app.get("/api/jobs/{key}")
async def status(key: str, request: Request, since: int = 0):
    job = authorized(key, request)
    # Segments from index `since` on; the browser keeps what it already has.
    return {"status": job.status, "stage":job.stage, "error": job.error,
            "partial": job.partial[max(since, 0):], "partial_count": len(job.partial)}


@app.get("/api/jobs/{key}/results")
async def results(key: str, request: Request):
    job = authorized(key, request)
    if job.status != "done":
        raise HTTPException(409, job.error or "Still processing.")
    return job.result


def advanced_calls():
    return 5


def standard(key, request):
    job = authorized(key, request)
    if not job.result or job.result["tier"] == "free" or job.result["mode"] != "practice":
        raise HTTPException(403, "Standard or Advanced practice required.")
    return job


def media_job(key, request):
    job = authorized(key, request)
    if not job.result or job.result["tier"] != "advanced":
        raise HTTPException(403, "Media excerpts need the Advanced mode. Standard never sends audio or video.")
    return job


@app.post("/api/jobs/{key}/estimate")
async def estimate(key: str, request: Request, body: coaching.Review):
    job = standard(key, request)
    return job.ledger.preview(job.result, body)


@app.post("/api/jobs/{key}/coach")
async def coach(key: str, request: Request, body: coaching.Approval):
    job = standard(key, request)
    return await job.ledger.confirm(body)


def scoring(key, request):
    """AI report cards need Standard or Advanced, in either workflow."""
    job = authorized(key, request)
    if not job.result or job.result["tier"] == "free":
        raise HTTPException(403, "AI scores need Standard or Advanced mode.")
    return job


@app.post("/api/jobs/{key}/scorecard/estimate")
async def scorecard_estimate(key: str, request: Request, body: scorecard.Request):
    job = scoring(key, request)
    return scorecard.preview(job.ledger, job.result, body)


@app.post("/api/jobs/{key}/scorecard")
async def scorecard_confirm(key: str, request: Request, body: coaching.Approval):
    job = scoring(key, request)
    return await job.ledger.confirm(body, stage="scorecard")


def political(key, request, paid=False):
    job = authorized(key, request)
    if not job.result or job.result["mode"]!="political" or (paid and job.result["tier"]=="free"):
        raise HTTPException(403, "Choose the appropriate political review mode.")
    return job


@app.post("/api/jobs/{key}/evidence")
async def evidence(key:str, request:Request, body:facts.EvidenceRequest):
    store = political(key, request).evidence
    # The proposition is for local comparison only. Send only the approved public query.
    result = await store.lookup(search.SearchRequest(**body.model_dump(exclude={"proposition"})))
    return {**result, "results": [
        {**page, "overlap": claims.compare_passage(body.proposition, page["excerpt"])}
        for page in result["results"]
    ]}


@app.post("/api/jobs/{key}/calculate")
async def calculate(key:str, request:Request, body:facts.Figures):
    political(key, request)
    return facts.calculate(body)


@app.post("/api/jobs/{key}/numbers")
async def numbers(key:str, request:Request, body:claims.Passages):
    political(key, request)
    return claims.review(body)


@app.post("/api/jobs/{key}/quotes")
async def speaker_quotes(key:str, request:Request, body:claims.Passages):
    political(key, request)
    return {"candidates": quotes.candidates([(p.index, p.text) for p in body.passages])}


@app.post("/api/jobs/{key}/facts/manual")
async def manual_verdict(key:str, request:Request, body:facts.ManualVerdict):
    return facts.manual(political(key, request), body)


@app.post("/api/jobs/{key}/facts/{stage}/estimate")
async def fact_estimate(key:str, request:Request, stage:Literal["extract","verify","style"], body:facts.RequestBody):
    return facts.preview(political(key, request, True),stage,body)


@app.post("/api/jobs/{key}/facts/{stage}/confirm")
async def fact_confirm(key:str, request:Request, stage:Literal["extract","verify","style"], body:coaching.Approval):
    return await political(key, request, True).ledger.confirm(body,stage)


@app.get("/api/vision/face-model")
def face_model():
    """The Face Landmarker model for the browser's live face mesh. It runs locally in the page."""
    if not vision.MODEL.is_file():
        raise HTTPException(404, "Face model not installed. Run backend/setup_vision.py.")
    return FileResponse(vision.MODEL, media_type="application/octet-stream")


@app.post("/api/jobs/{key}/excerpts")
async def excerpt_preview(key:str, request:Request, body:advanced.Excerpt):
    return advanced.preview(media_job(key, request), body)


@app.post("/api/jobs/{key}/excerpts/confirm")
async def excerpt_confirm(key:str, request:Request, body:advanced.ExcerptApproval):
    return await advanced.confirm(media_job(key, request), body)


@app.post("/api/jobs/{key}/corrections")
async def correction(key:str, request:Request, body:advanced.Decision):
    return advanced.decide(media_job(key, request), body)


@app.delete("/api/jobs/{key}", status_code=204)
async def discard(key: str, request: Request):
    job = authorized(key, request)
    if job.ledger.running:
        raise HTTPException(409,"Coaching is still running.")
    job.cancelled.set()
    if job.task:
        await job.task
    jobs.pop(key, None)


if (ROOT / "frontend/dist").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "frontend/dist", html=True))
