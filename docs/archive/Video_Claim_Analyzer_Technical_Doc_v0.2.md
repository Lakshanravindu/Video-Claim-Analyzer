# Video Claim Analyzer — Technical Document

> Archived draft. See [SpeakLens AI](../SpeakLens_AI_Technical_Doc.md) for the current specification.

**Version:** 0.2 (MVP, stateless)
**Type:** Personal / portfolio project
**Status:** Draft

---

## 1. Overview

Video Claim Analyzer is a web app where a user uploads a recorded video. The app:

1. Transcribes what is said.
2. Pulls out factual claims and checks each one against external sources.
3. Measures the speaker's **speaking style**: pace, pauses, filler words and eye contact.
4. Shows everything on a results dashboard.

The app is **stateless**: it has no database and keeps no files. A video is processed in a temporary folder and deleted as soon as the analysis finishes. Results live only in the browser until the user closes the tab.

### 1.1 What this app is NOT

This is **not** a lie detector. Research does not support detecting deception from facial expressions, voice or body language. The app therefore:

- never outputs a "lie score", "honesty %" or "deception probability"
- never labels a person as truthful or lying
- judges **claims** (against evidence), never **people** (against their behaviour)

Speaking-style metrics are shown only as neutral delivery feedback (e.g. for presentation or interview practice).

---

## 2. Scope

### In scope (MVP)

| Feature | Description |
|---|---|
| Video upload | MP4 / MOV / WebM, max 5 minutes, max 200 MB |
| Transcription | Timestamped transcript (word-level timing) |
| Claim extraction | AI finds checkable factual statements in the transcript |
| Fact-checking | Each claim gets a verdict + sources |
| Speaking-style metrics | Words per minute, pauses, filler words, eye-contact ratio |
| Results dashboard | Video player synced with transcript, claims and metrics |
| Export results | Download results as a JSON file (optional, client-side) |

### Out of scope (later versions)

- Saved history of past analyses (would need a database)
- User accounts
- Live webcam analysis
- PDF report export
- Multi-speaker separation (diarization)
- Sinhala-language videos (English only for MVP)

---

## 3. Architecture

```mermaid
flowchart LR
    U[User Browser<br/>React + TS] -->|1. upload video| API[FastAPI Backend]
    API -->|save to temp folder| TMP[/Temp files/]
    API -->|background task| W[Analysis Worker]
    W -->|extract audio + frames| FF[FFmpeg]
    W -->|transcribe + claims + fact-check| AI[OpenAI API<br/>GPT-6.3 Astra]
    W -->|face landmarks| MP[MediaPipe]
    W -->|store result| MEM[(In-memory job store)]
    W -->|delete| TMP
    U -->|2. poll status / get results| API
```

**Flow:**

1. Frontend uploads the video → backend writes it to a temp folder, creates an in-memory job, returns `job_id`.
2. A background task runs the pipeline (Section 5).
3. When the pipeline finishes (success **or** failure), the temp folder is deleted.
4. Frontend polls `GET /jobs/{id}` every 3 seconds until `status = done`.
5. Frontend fetches results once; the backend then removes the job from memory.
6. The video player in the browser uses the **local file** (`URL.createObjectURL`) and does not download the video back from the server.

### 3.1 Why there's still a small "job store"

Analysis takes 1–3 minutes, which is too long for a single HTTP request. The backend keeps a plain Python dict:

```python
jobs: dict[str, Job] = {}   # job_id -> {status, progress, result, created_at}
```

- Entries are removed when results are fetched, or after **30 minutes** (cleanup loop).
- If the server restarts, in-progress jobs are lost. That's fine for a portfolio demo.
- Works with **one backend instance only**. Scaling to more instances would need Redis.

---

## 4. Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | **React + TypeScript (Vite)** | Fast setup, typed, good for a portfolio |
| UI | **Tailwind CSS + shadcn/ui** | Clean dashboard with little custom CSS |
| Waveform | **wavesurfer.js** | Draws the waveform from the local file, marks pauses |
| Charts | **Recharts** | Simple charts for pace over time |
| Backend | **Python 3.11 + FastAPI** | Python has the best audio/vision libraries |
| Background jobs | **FastAPI BackgroundTasks** + in-memory dict | No Redis or database needed |
| Temp files | Python `tempfile.TemporaryDirectory` | Deleted automatically, even on errors |
| Media processing | **FFmpeg** | Extract audio, sample video frames |
| Face analysis | **MediaPipe Face Landmarker (Python)** | Face + iris landmarks for eye contact |
| Audio analysis | **webrtcvad** | Voice activity detection → pause detection |
| AI | **OpenAI API — GPT-6.3 Astra** | Transcription, claim extraction, fact-checking with web search |
| Deployment | Frontend → **Vercel**, Backend → **Render / Railway** | Free / cheap tiers |

**Removed:** Supabase (database, storage, auth) and Web Audio API.

> ⚠️ Before coding, check the current OpenAI API docs for GPT-6.3 Astra: the exact model ID, whether video/audio input is accepted directly, how web search is enabled, and pricing.

---

## 5. Analysis Pipeline

```
video (temp folder)
  │
  ├─► [1] FFmpeg: extract audio → audio.wav (16 kHz mono)
  │
  ├─► [2] Transcription → transcript with word timestamps
  │
  ├─► [3] Speech metrics (local, from transcript + audio)
  │       - words per minute (overall + per 15 s window)
  │       - pauses > 0.7 s (webrtcvad)
  │       - filler words ("um", "uh", "like", "you know")
  │
  ├─► [4] Eye-contact metric (local)
  │       - sample 5 frames/sec with FFmpeg
  │       - MediaPipe iris landmarks → is gaze near camera?
  │       - eye_contact_ratio = frames_looking / frames_with_face
  │
  ├─► [5] Claim extraction (AI)
  │       - input: transcript
  │       - output: list of checkable factual claims + timestamps
  │
  ├─► [6] Fact-check (AI + web search), one call per claim
  │       - output: verdict + short explanation + source URLs
  │
  └─► [7] Save result to job store → delete temp folder
```

Steps 3–4 and 5–6 can run in parallel.

### 5.1 Claim extraction prompt (summary)

> From this transcript, list only **specific, checkable factual claims** (numbers, dates, events, scientific statements). Skip opinions, predictions and personal statements. Return JSON.

```json
{
  "claims": [
    { "text": "The Eiffel Tower is 330 metres tall", "start_sec": 12.4, "end_sec": 15.1 }
  ]
}
```

### 5.2 Fact-check output schema

```json
{
  "claim": "The Eiffel Tower is 330 metres tall",
  "verdict": "supported | contradicted | mixed | unverifiable",
  "explanation": "One or two sentences.",
  "sources": [{ "title": "...", "url": "https://..." }],
  "confidence": "high | medium | low"
}
```

Rules:
- A verdict other than `unverifiable` **must** include at least one source URL.
- If no reliable source is found, the verdict is `unverifiable` (never guess).

---

## 6. Speaking-Style Metrics

| Metric | How it is calculated | Shown as |
|---|---|---|
| Speaking pace | words ÷ speaking minutes | WPM number + line chart over time |
| Pauses | silence gaps > 0.7 s from VAD | Count, avg length, markers on waveform |
| Filler words | match a filler word list in transcript | Count + per-minute rate |
| Eye contact | % of face frames with gaze toward camera | Percentage |

**Display rule:** metrics are shown with neutral reference ranges (e.g. "typical conversational pace: 120–160 WPM"). Never tie them to honesty or credibility.

---

## 7. Data Types (no database)

The backend only keeps these objects in memory, and the frontend keeps them in React state.

```ts
// frontend/src/lib/types.ts
type JobStatus = "queued" | "processing" | "done" | "failed";

interface Word { word: string; start: number; end: number; }

interface Claim {
  text: string;
  start_sec: number;
  end_sec: number;
  verdict: "supported" | "contradicted" | "mixed" | "unverifiable";
  explanation: string;
  sources: { title: string; url: string }[];
  confidence: "high" | "medium" | "low";
}

interface SpeechMetrics {
  wpm_overall: number;
  wpm_timeline: { t: number; wpm: number }[];
  pauses: { start: number; end: number }[];
  filler_count: number;
  filler_per_min: number;
  eye_contact_ratio: number | null;   // null if no face detected
}

interface AnalysisResult {
  duration_sec: number;
  transcript: { text: string; words: Word[] };
  claims: Claim[];
  metrics: SpeechMetrics;
}
```

---

## 8. API Endpoints (FastAPI)

| Method | Path | Description |
|---|---|---|
| `POST` | `/jobs` | Upload video (multipart). Returns `{ job_id }` |
| `GET` | `/jobs/{id}` | `{ status, progress_step }` |
| `GET` | `/jobs/{id}/results` | Returns `AnalysisResult`, then removes the job from memory |

No `DELETE` endpoint is needed: nothing is stored.

---

## 9. Frontend Pages

1. **Upload page:** drag-and-drop area, consent checkbox, file size/length checks (done in the browser before upload).
2. **Processing page:** progress steps (Uploading → Transcribing → Checking claims → Done).
3. **Results dashboard**
   - Left: video player (local file) + waveform (pauses marked)
   - Right, tab 1 — **Claims:** cards coloured by verdict; clicking a card jumps the video to that timestamp
   - Right, tab 2 — **Transcript:** highlights the current word while the video plays
   - Right, tab 3 — **Speaking style:** WPM chart, pause count, filler words, eye contact
   - **"Download results (JSON)"** button, so the user can keep a copy
   - Notice: *"Results are not saved. Closing this tab clears them."*
   - Footer disclaimer: *"This tool checks claims against sources. It does not and cannot detect lies."*

---

## 10. Project Structure

```
video-claim-analyzer/
├── frontend/
│   ├── src/
│   │   ├── pages/        Upload.tsx, Processing.tsx, Results.tsx
│   │   ├── components/   VideoPlayer, Waveform, ClaimCard, MetricsPanel, TranscriptView
│   │   ├── lib/          api.ts, types.ts
│   │   └── main.tsx
│   └── package.json
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI routes
│   │   ├── jobs.py           # in-memory job store + 30-min cleanup
│   │   ├── pipeline.py       # orchestrates steps 1–7
│   │   ├── media.py          # FFmpeg helpers
│   │   ├── speech_metrics.py # WPM, pauses, fillers
│   │   ├── gaze.py           # MediaPipe eye contact
│   │   └── ai.py             # OpenAI calls (transcribe, claims, fact-check)
│   ├── requirements.txt
│   └── Dockerfile            # includes ffmpeg
└── README.md
```

---

## 11. Environment Variables

```env
# backend/.env
OPENAI_API_KEY=
OPENAI_MODEL=            # GPT-6.3 Astra model ID from OpenAI docs
MAX_VIDEO_SECONDS=300
MAX_VIDEO_MB=200
JOB_TTL_MINUTES=30
ALLOWED_ORIGIN=http://localhost:5173

# frontend/.env
VITE_API_URL=http://localhost:8000
```

Never commit `.env` files. The OpenAI key stays on the backend only.

---

## 12. Privacy & Responsible Use

- **No storage:** videos are deleted right after analysis (also on errors); results are dropped from memory once delivered or after 30 minutes.
- **No logs of content:** don't log transcripts or file names; log only job IDs and timings.
- **Third-party processing:** audio/transcript is sent to the OpenAI API for analysis. Mention this on the upload page and link OpenAI's API data policy.
- **Consent checkbox** on upload: *"I am the person in this video, or I have their permission to analyse it."*
- No face data or biometric templates are kept; only the final metric numbers.
- Analysis of minors, or use for hiring, policing or other high-stakes decisions about people, is not allowed (state this in the README).

---

## 13. Known Limitations

- Results are lost on page refresh unless the user downloads the JSON.
- In-progress jobs are lost if the backend restarts (e.g. free-tier sleep on Render).
- Single backend instance only (in-memory job store).
- Transcription accuracy drops with background noise and heavy accents.
- The eye-contact metric is approximate; glasses, poor lighting and side angles reduce accuracy.
- Fact-checking depends on what web search returns; very recent or local claims may be `unverifiable`.
- One speaker per video is assumed.

---

## 14. Milestones

| # | Milestone | Done when |
|---|---|---|
| 1 | Project setup | Frontend + backend run locally and talk to each other |
| 2 | Upload + job store | Upload creates a job; temp file is deleted after processing |
| 3 | Transcription | Timestamped transcript returned |
| 4 | Speech metrics | WPM, pauses, filler words calculated |
| 5 | Eye contact | Eye-contact ratio calculated from video frames |
| 6 | Claims + fact-check | Claims extracted and checked with sources |
| 7 | Results dashboard | Full dashboard with synced video, transcript, claims, JSON export |
| 8 | Polish + deploy | Deployed on Vercel + Render, README with screenshots |

---

## 15. Cost Estimate (rough)

Hosting is free-tier (Vercel + Render). The only real cost is the OpenAI API: one transcription + one claim-extraction call + one fact-check call per claim (with web search). A 3-minute video with ~8 claims needs about **10 API calls**. Check current GPT-6.3 Astra pricing and set a **monthly spending limit** in the OpenAI dashboard before testing.
