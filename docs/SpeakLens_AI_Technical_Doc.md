# SpeakLens AI — Technical Document

**Version 1.1** · Product and engineering specification · Proposed implementation
**Project type** MIT-licensed open-source web application · **Default storage** Stateless

## 1. Product goals

SpeakLens AI helps a person rehearse an interview alone and helps a viewer investigate statements in a political speech. Both workflows use a timestamped video player. Each answers different questions.

| Workflow | User question | First result |
|---|---|---|
| Interview Practice | Did I answer the question clearly and professionally? What should I try next? | A replayable coaching report, revised answer and follow-up question |
| Political Statement Analysis | What exactly did the speaker say? Does the available evidence support it? What changed during the speech? | A claim-by-claim evidence report and a separate delivery timeline |

Version 1.1 adds hybrid analysis to the v1.0 design. Section 13 separates planned releases.

### 1.1 Choosing an analysis mode

Choose the workflow first (practice or political), then independently select an analysis mode. The API calls this second choice **tier**. Free is the default. These are processing options, not subscriptions.

| Capability | Free | Standard | Advanced |
|---|---|---|---|
| Local transcript, audio, face, pose and timeline | Yes | Yes | Yes |
| Public search with separate permission | Free quota | Free quota | Free quota |
| Questions, feedback and answer relevance | Manual checklist | Astra text | Astra text |
| Claims, comparisons and evidence review | Manual | Astra text | Astra text |
| Audio/video cross-check and visual claim verification | Manual replay | Manual replay | Astra on selected excerpts |
| Paid dependency | None | GPT-6.3 Astra | GPT-6.3 Astra |

Free includes manual question entry and public query selection. Standard sends only approved text and relevant numeric summaries. Advanced adds individually approved media excerpts. Without media approval, retain Standard results and explain skipped checks. Without text approval or an OpenAI key, offer Free. Never upgrade automatically. No paid search, speech service or secondary model in any tier.

### 1.2 What the report can establish

- **Factual accuracy.** A specific statement can be contradicted by records. Show the exact words, relevant dates, conflicting figures and sources. A false statement alone does not establish that the speaker knowingly lied.
- **Stress or fear.** Show changes in pitch, pauses, pace, facial movement and camera orientation. These signals have multiple explanations. Only the practice user can label their own experience, optionally and privately.
- **Public image.** Check specific representations against documented actions, previous statements or records. Show both excerpts and any differences in scope, date or circumstances. Motive, sincerity and a fabricated persona cannot be established from appearance or delivery.
- **Professional communication.** Evaluate a practice answer against the chosen task. Never score a person's character, employability, accent or appearance.

No labels, percentages, proxy scores or color-coded warnings for lying, honesty, fear, stress, authenticity or trustworthiness. A disclaimer alone is insufficient. Keep delivery signals out of claim verification and keep verdicts out of movement detection. Do not rank politicians or candidates.

Research background on [facial movements and emotion inference](https://journals.sagepub.com/eprint/saues8um69en8tsmugf9/full) and [acoustic measures of stress and negative emotions](https://pmc.ncbi.nlm.nih.gov/articles/PMC12289014/).

## 2. User journeys

### 2.1 Interview Practice

1. Choose the role, seniority, interview type (behavioral, technical or general), response language and optional time target. Paste a question or generate one from the role and an optional redacted job description.
2. Show one question at a time with optional preparation timer. Record an answer in the browser with explicit camera and microphone permission or upload a recording. Allow preview, retake and discard before upload. A recording is analyzed after it ends.
3. Review the transcript, especially names and numbers. Identify a personal moment of stress, fear or uncertainty on the timeline if desired. These notes stay in browser memory.
4. Review the answer against the question. For behavioral prompts, identify Situation, Task, Action and Result (STAR). For technical prompts, look for a stated approach, reasoning, trade-offs and a way to verify the solution.
5. Show up to three strengths and three prioritized improvements with timestamps, evidence and a specific exercise. Offer a professional rewrite preserving the speaker's meaning. Ask for missing facts instead of inventing achievements, numbers or experience.
6. Generate a follow-up question based on the answer, then retry or continue. Offer a short practice plan and compare attempts in the same tab or with an imported report.

**Example** — At 00:32 the answer switches from “I investigated the failure” to “we fixed it.” Ask “What did you personally change, and how did you check that it worked?” Suggest a 60-second retry covering action and outcome. Keep private employment history out of public web searches.

Additional coaching presets cover business presentations, public speaking, academic presentations, news reporting, casual conversation, debates and product pitches. Adapt the rubric to the audience and purpose. For example, a pitch needs a clear request and a debate needs an answer to the opposing argument.

### 2.2 Political Statement Analysis

1. Upload an authorized public speech or interview clip. Supply the original source link, event date, country or jurisdiction, speaker label and optional surrounding context. Distinguish recording date from publication date and verification date. Treat user-supplied metadata as unverified.
2. Confirm the speaker's turns and review the timestamped transcript. Keep interviewer questions and quotes from other people distinct. If attribution is uncertain, ask the user to mark the relevant span or leave it unassigned. No facial identity recognition.
3. Select a claim to see the original quote, surrounding sentences, normalized proposition, evidence for and against, verdict, limitations and source links. Click the quote to replay the segment.
4. Open **Consistency** to compare earlier statements in the clip, user-supplied excerpts or sourced public records. Show apparent conflicts side by side. Distinguish changed policy, changed circumstances, differing definitions and unresolved discrepancies. An inconsistent account alone does not settle which statement is accurate.
5. Open **Delivery** to inspect observable changes at any timestamp. Use the same playhead for navigation. Never imply that a coincident change explains a claim's accuracy.

**Illustrative example with fictional data**

> **00:42–00:49** “We reduced the annual cost from 100 million to 80 million, a 40% reduction.”

Split into two checks. The stated numbers imply a 20% reduction, calculated as (100 − 80) / 100 × 100. Show this arithmetic discrepancy even if underlying expenditure records are unavailable. Leave the actual amounts unverified until comparable accounts are found. If a report confirms both amounts for the same period, currency and program, cite it and mark the 40% claim contradicted. No conclusion about intent follows.

## 3. Inputs, languages and quality checks

- Start with one visible speaker, MP4, MOV or WebM, up to **300 seconds and 200 MB** per clip. Validate size, duration, decodable streams and format in the browser and again on the server. Reject corrupt or over-limit files before paid processing. Require usable audio for speech analysis.
- Offer automatic language detection with manual override for English, Sinhala and mixed Sinhala-English. Preserve original script, code-switching and word timestamps. Keep translations separate from quoted text. Allow Sinhala or English coaching, evidence explanations and reports.
- For local claims, search in the original language and relevant alternate spellings, including English. Preserve source language, units and local number expressions such as lakh and crore. Flag uncertain names, dates, negation and numerals for review.
- Check lighting, blur, face visibility, occlusion, camera angle, framing, background noise, clipping, low microphone level and possible audio/video offset. Flag suspected cuts and changes in microphone or camera. Report unknown when synchronization cannot be assessed.
- No face, glasses glare, off-screen speech, multiple faces or poor lighting can make visual measurements unavailable. Retain usable audio and evidence results. Disable per-person metrics for ambiguous intervals. Later versions can add speaker diarization with manual confirmation.
- Show coverage, affected timestamps and a correction such as “Move the light in front of you.” Missing measurements are unavailable, never zero.

## 4. Hybrid analysis architecture

~~~mermaid
flowchart TD
    UI[Browser and local player] --> API[FastAPI job manager]
    API --> Local[FFmpeg, faster-whisper, MediaPipe and acoustic analysis]
    Local --> Review[Review transcript and speaker turns]
    Local --> Timeline[Independent delivery timeline]
    Review --> Free[Free manual review]
    Review -->|Standard or Advanced with consent| Text[Astra text analysis]
    UI -->|Advanced approved excerpts only| Cross[Astra media cross-check]
    Cross -->|Confirm proposed corrections| Review
    Free -->|Selected public queries| Search[Free evidence lookup]
    Text -->|Selected public queries| Search
    Search --> Evidence[Manual review or Astra evidence synthesis]
    Timeline --> Report[Timestamped report]
    Evidence --> Report
    Free --> Report
    Text --> Report
    Cross --> Report
~~~

### 4.1 Components

| Layer | Proposed implementation |
|---|---|
| Web | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, MediaRecorder, local object URLs |
| Playback and reports | wavesurfer.js, Recharts, accessible HTML tables, React PDF, JSON export |
| API and jobs | Python 3.11, FastAPI, Pydantic, bounded local worker pool, in-memory job map |
| Media | FFprobe for metadata, FFmpeg for decoding and synchronization, OpenCV for image quality |
| Vision | MediaPipe Face Landmarker with blendshapes, Pose Landmarker and Hand Landmarker |
| Audio | NumPy, SciPy, Librosa, Parselmouth (Praat), Silero VAD or WebRTC VAD |
| Speech recognition | Local [faster-whisper](https://github.com/SYSTRAN/faster-whisper) with CPU INT8 and word timestamps |
| Text and evidence | OpenAI Responses API with [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra), Tavily Basic Search on the free plan, structured outputs and local numeric checks |
| Deployment | Local FastAPI and Vite, one API process. Optional Docker packaging. No paid hosting required. |

Test timestamp support, Sinhala and mixed-language accuracy, disfluency retention, citation retrieval, latency, cost and hosting memory. Keep adapters replaceable. Never assume a single model supports every stage.

### 4.2 Processing lifecycle

1. Create an opaque job ID and separate random access token. Stream upload into an isolated temporary directory. Return the credentials to the originating browser.
2. Extract mono 16 kHz PCM for recognition and speech detection. Retain original timing and unnormalized levels for acoustic analysis. Decode video frames incrementally using presentation timestamps. All offsets are seconds from the start of local playback.
3. Run quality checks, transcription and local measurements under concurrency limits. Keep a verbatim transcript for speech metrics and a separate editable copy for content analysis.
4. Delete server-side originals and intermediate files after local extraction, including on failure or cancellation. The browser retains the user's local file for playback and optional excerpt selection.
5. Pause for transcript review. Free users mark claims manually. For Advanced, preview and approve excerpts before cross-checking. Apply corrections only after review. Preserve original spans, mark approximate alignment and invalidate dependent checks after edits. Never invent word timings.
6. Run the chosen workflow within the tier. Confirm text before Astra calls and confirm generated public queries separately before search. Return to review whenever corrections or new searches require approval. Validate structured outputs, citations, ranges and timestamps. Preserve partial results on failure.
7. The browser polls every three seconds, fetches the report and acknowledges receipt by deleting the job. Allow retries until acknowledgement or expiry. Revoke local object URLs when discarded.

## 5. Speech, face and body measurements

### 5.1 Speech and audio

| Metric | Calculation and presentation |
|---|---|
| Speaking rate | Words per elapsed minute of the selected answer, including internal pauses. Show overall and 15-second windows. Display active-speech rate separately using voiced minutes. |
| Pauses | Mark non-speech gaps over 0.7 seconds between speech segments. Show count, mean, longest, total silence and speech/silence proportions. Separate leading and trailing silence. |
| Fillers | Context-aware matches per minute with clickable examples. English candidates include “um”, “uh”, “like” and “you know”. Sinhala candidates include “මේ”, “ඉතින්”, “අර” and “ඒ කියන්නේ”. Exclude ordinary grammatical uses. |
| Hesitation and repetition | Highlight restarts, unfinished phrases, repeated words or sentences and possible repairs. Allow dismissal of deliberate emphasis. |
| Pitch and intonation | Estimate fundamental frequency on voiced frames. Show median Hz, range and variation over time. Flag limited variation only as a practice observation. |
| Volume and stability | Plot relative RMS level in dBFS, level variation and pitch variation over stable voiced sections. Mark clipping, automatic gain changes and unreliable estimates. |
| Clarity | Separate recording intelligibility from sentence clarity. Cite difficult passages and request playback when recognition is uncertain. Never equate recognition errors with poor pronunciation. |

Use language-specific tokenization and show the count method. Do not compare Sinhala and English against the same fixed pace target. If the recognizer removes disfluencies, mark filler counts incomplete. Suppress ratios with zero denominators.

### 5.2 Face and upper body

| Signal | Measurement |
|---|---|
| Face visibility | Usable face time divided by sampled video time, with exclusions shown |
| Camera-facing gaze | Estimated near-camera time divided by valid gaze time. Label as approximate, especially with teleprompters, notes and side cameras. |
| Eyes and eyebrows | Blink events per usable minute and eyebrow movement relative to a local baseline |
| Mouth and expression | Lip press, mouth movement, smile-like movements and overall variation in facial landmarks. Account for articulation. |
| Head and posture | Head orientation, nods, torso position, shoulder movement and camera framing |
| Hands and gestures | Gesture frequency, repetitive movements and changes in visible hand position while hands are in frame |

Start at 5 frames per second for coarse framing and orientation. Use native timestamps and a separate higher-rate pass for brief events such as blinks. Validate timing against annotated clips before enabling event counts. Skip measurements unsupported by the source frame rate. Keep landmarks transient and aggregate measurements by interval.

### 5.3 Change timeline

Compare each speaker with their own usable segments in the same recording. Start with 15-second windows and a 5-second stride. Use per-feature medians and median absolute deviations, with minimum practical changes calibrated on annotated clips. Require sufficient valid windows and coverage. For short clips or flat baselines show raw values only. Split at edits and speaker changes. Merge overlapping events and avoid comparing non-equivalent camera angles.

Each event includes start, end, measured value, reference value, unit, valid coverage and relevant quality warnings. Display individual signals, never a combined stress index. Practice users can toggle their self-reported notes independently.

**Example** — 01:20–01:45. Pace rose from a clip median of 125 to 160 words/minute. Three pauses exceeded 0.7 seconds. Gaze was unavailable because the shot changed. Select the interval to replay it.

## 6. Professional communication and coaching

Use a visible, versioned rubric for the selected context. The following weights are proposed defaults for interview practice.

| Dimension | Weight | Evidence |
|---|---:|---|
| Relevance and answer structure | 25% | Direct response, logical sequence, role-specific example and outcome |
| Clarity | 15% | Understandable explanation with concrete details |
| Conciseness | 15% | Avoidable repetition and relevance to the time target |
| Grammar and language | 10% | Meaning-affecting issues in reviewed text |
| Vocabulary suitability | 10% | Terms appropriate for the audience |
| Tone appropriateness | 10% | Respectful phrasing and fit to the task |
| Pace | 10% | Whether fast or slow sections impede the answer |
| Filler management | 5% | Disfluencies that interrupt meaning |

Rate each supported dimension from 0 to 4. Use 0 for an observed unmet requirement, 2 for partial fulfillment and 4 for clear consistent fulfillment. Use 1 and 3 for intermediate cases. Require a timestamped example and explanation for each rating. Missing evidence is unrated.

Compute the optional coaching score as 25 × sum(weight × rating) / sum(rated weights). Show the rated weight and rubric version. Withhold the total below 75% coverage or without relevance and clarity. This is a practice aid with provisional weights. Disable the total for political clips. Never score gaze, involuntary movements, disability, accent, identity or inferred emotions.

For each recommendation return an observation, why it matters for this prompt, a suggested alternative and one exercise. Let users compare the original and rewritten answers. Preserve uncertainty and factual meaning. Never introduce unsupported performance claims.

### 6.1 Question–Answer Relevance Analysis

For either workflow, pair a confirmed question with the respondent's turns. Split compound questions into requested points. For each point, cite the answer span or show what remains missing. Use answered, partial, unaddressed or unclear. Preserve explicit refusals, requests for clarification and interruptions in context. Human reviewers supply annotations in Free. Standard and Advanced use only reviewed words for automated coverage. If a speech contains no question, omit this panel.

**Example** — Asked “How much will it cost and when will it start?”, the speaker replies “Work begins in June.” Mark timing answered and cost unaddressed. Neither the reason for the omission nor the accuracy of the June date follows from relevance.

## 7. Political claim verification

### 7.1 Extraction and retrieval

1. Classify passages as factual assertion, statistic, opinion, prediction, quotation or personal account. Separate independently checkable components. Preserve negation, qualifiers and who said what. A quotation can be checked for attribution separately from its contents.
2. Capture original words, timestamps, context, subject, measure, jurisdiction, units, comparison period and relevant date. Resolve “last year” against the event date. Ask for missing context or leave it unresolved.
3. Deduplicate repeated propositions while retaining all occurrences. Show the user which claims will be searched. Search only selected public statements. Exclude unrelated personal details.
4. Prefer original legislation, budgets, official statistics, audit reports, parliamentary records and full recordings. Seek independent corroboration, particularly for disputed figures. Syndicated copies count as one source. A politician's own speech can establish what they said, not whether the underlying assertion is correct.
5. Check that each cited passage actually supports the conclusion. Record title, publisher, URL, publication date when available, retrieval time, page or section, short evidence preview, stance and limitations. Distinguish supporting, conflicting and contextual evidence. Never fabricate links or use search snippets alone.
6. Recalculate totals, denominators, percentage changes and percentage points in code. Check currency, scale, nominal versus real values, fiscal versus calendar years and revisions. Show the formula and underlying values.
7. Compare the original event date with evidence dates. Separate accuracy at the time of speaking from later developments. Record conflicts within the video and across dated public statements independently of verdicts.

### 7.2 Verdict rules

| Display | API value | Rule |
|---|---|---|
| Supported | supported | Comparable reliable evidence supports the material claim |
| Contradicted | contradicted | Comparable reliable evidence directly conflicts with it |
| Partially supported | partially_supported | An inseparable claim has supported and unsupported elements. Name both. |
| Missing context | missing_context | A documented omission materially changes the interpretation |
| Outdated | outdated | Information was already superseded at the relevant time |
| Unverifiable | unverifiable | Available evidence is insufficient, ambiguous or in unresolved conflict |

Every substantive external verdict needs a verified citation and an explanation. With no usable sources, return unverifiable and explain the gap. Keep arithmetic checks separate. Opinions and predictions are marked outside scope. Search failures, unprocessed claims and budget limits are marked pending, failed or skipped, never counted as factual outcomes. Display evidence strength with reasons based on directness, independence and comparability. Do not derive a person-level truth percentage.

### 7.3 GPT Audio/Video Cross-checking

In Advanced, flag uncertain numbers, names, negation and possible mismatches between captions and speech. Let the user select the interval and audio or video independently. Use [Astra media understanding](https://developers.openai.com/api/docs/guides/tools-video-understanding) only within that selection. Restrict each read to approved bounds and map clip offsets back to original timestamps. For audio-only permission strip images. For visual-only permission remove sound. Never send the entire recording by default.

Display original recognition, suggested wording, supporting interval and reason side by side. Distinguish spoken words from subtitles and on-screen text. Preserve disagreements for replay, especially Sinhala-English switches and decimal values. A second model reading is not independent factual evidence. Skip noisy, ambiguous or unavailable segments. A reviewer must confirm a change before recalculation.

### 7.4 Visual Claim Verification

1. Match a spoken claim to a visible chart, slide, document or caption. Record frame time, labels, axes, legend, units, dates, source attribution and printed values. In Advanced, Astra proposes these fields for user confirmation. Allow manual transcription in every tier.
2. Check comparability before computing locally. Missing units, cropped axes, unclear labels or different populations produce an inconclusive comparison. Never estimate precise numbers from bar heights alone.
3. Display the quote, replay link, confirmed values, formula and result separately from the external verdict. For example, a change from 8% to 6% is a fall of 2 percentage points or 25% relative. That conflicts with a spoken 50% reduction if both refer to the same series. The slide itself may still be wrong.

### 7.5 Speaker statements about feelings and context

Political interviews can contain direct accounts of fear or pressure. Build a **Speaker's own words** panel with the following independent records.

- **Self-report.** Extract a first-person quote with speaker, time, surrounding question, event referred to and original language. Verify attribution, negation, quotation, hypothetical wording and time reference against playback. Require confirmation before displaying an excerpt. “I was afraid last year” describes a past experience. “They say I am afraid” is attributed speech. Neither establishes present fear.
- **Recorded context.** Show interruptions, cuts, topic changes and verified question coverage. Link to the separate measurement timeline in section 5.3. Never aggregate these observations into an emotional state or use them to authenticate a quote.
- **Missing evidence.** If no direct account is available, display “No direct statement about feelings found in this clip.” Leave the person's internal state undetermined. Show conflicting accounts with dates and links without deciding sincerity.

A proposed interview study can invite willing speakers to annotate their own recordings after playback, including an option to skip. Keep those notes private and separate from public reports. Compare timestamps descriptively within that recording. Do not transfer labels to other speakers or train a political profiling system.

## 8. Dashboard and exports

- **Start** — Workflow and tier selectors, language, recording or upload, purpose-specific consent and processing disclosure. Include an optional audio-only analysis setting that skips visual measurements.
- **Processing** — Upload, quality checks, transcription, review, selected analysis and completion. Show cancellation and per-stage failures.
- **Overview** — Practice opens with the question, answer feedback and retry button. Political analysis opens with claim counts by verdict, unresolved items and evidence coverage.
- **Player** — Local video, waveform, pause markers, current-word highlighting and keyboard-accessible timestamp links. Use a shared playhead for charts, transcript, claims and feedback. Stack panels on mobile.
- **Tabs** — Transcript, Voice, Facial Movements, Body Language, Changes and Answer Relevance where applicable. Add Communication and AI Coach for practice. Add Claims, Sources, Consistency, Visual Checks and Speaker's Own Words for political analysis. Display cross-check suggestions beside playback. Provide text alternatives and explain skipped checks.
- **Export** — Generate JSON and PDF in the browser with methodology, timestamps, limitations, rubric version and clickable sources. Embed a Sinhala-capable font and test shaping. Exclude raw media, landmarks, tokens and private notes by default. Let users omit transcripts.
- **Compare attempts** — Import a schema-validated JSON report or use the current tab. Compare pace, fillers, pauses, optional camera-facing time and rubric scores side by side. Flag different questions, languages, measurement versions or quality. Suppress score deltas across incompatible rubrics.
- **Retention notice** — Closing or refreshing the tab loses unsaved work. Offer download before leaving. A local export remains on the user's device.

## 9. API and data contracts

All job endpoints after creation require the job token as a bearer credential. Keep tokens in memory. Use HTTPS outside local development.

| Method and route | Contract |
|---|---|
| POST /practice/questions | Tier, role, prompt type and language. Free uses local prompts. Paid generation requires explicit consent for the selected text. |
| POST /jobs | Multipart video, workflow (mode), tier, language, options, consent and question or speech metadata → 202 with job_id, token and expiry |
| POST /jobs/{id}/excerpts | Advanced only during review. Submit a trimmed excerpt, original interval, allowed tracks and one-use approval bound to the job, content digest and scope. Reject changed, replayed or out-of-range submissions. |
| GET /jobs/{id} | Status, stage, warnings, expiry and retryable errors |
| GET /jobs/{id}/review | Transcript, tentative claims or question, quality flags and speaker spans |
| POST /jobs/{id}/review | Confirm corrections, speaker intervals and public search selection. Regenerate changed claim candidates for confirmation before searching. |
| GET /jobs/{id}/results | Repeatable read of a complete or partial report until deletion or expiry |
| DELETE /jobs/{id} | Cancel pending work, release resources and remove results. Also used after successful retrieval. |

States follow queued → processing → awaiting_review → processing → done or partial. Review may repeat before finalization. Terminal errors use failed or cancelled. Reject invalid transitions and duplicate processing requests. Return 413 for excessive size, 415 for unsupported types, 422 for unusable input, 429 for capacity limits and 404 for unknown, expired or unauthorized jobs.

### 9.1 Core report types

~~~ts
type Mode = "practice" | "political"
type Verdict = "supported" | "contradicted" | "partially_supported"
  | "missing_context" | "outdated" | "unverifiable"
type Span = { start_sec: number, end_sec: number }
type Word = Span & { text: string, language: string, approximate: boolean }
type Segment = Span & {
  speaker: string | null, original: string, reviewed: string, words: Word[]
}
type Measure = Span & {
  metric: string, value: number | null, unit: string, baseline: number | null,
  coverage: number, warnings: string[]
}
type Evidence = {
  title: string, publisher: string, url: string, published: string | null,
  retrieved_at: string, locator: string, preview: string, language: string,
  stance: "supports" | "conflicts" | "context", limitations: string[]
}
type Claim = {
  id: string, occurrences: Span[], quote: string, context: string,
  proposition: string, as_of: string | null, jurisdiction: string | null,
  status: "checked" | "pending" | "skipped" | "failed" | "outside_scope",
  verdict: Verdict | null, explanation: string, sources: Evidence[],
  evidence_strength: "high" | "medium" | "low" | null,
  strength_reason: string, calculations: string[]
}
type Comparison = {
  first: string, second: string, spans: Span[], sources: Evidence[],
  scope_differences: string[], explanation: string
}
type Feedback = Span & {
  observation: string, impact: string, alternative: string, exercise: string
}
type Coaching = {
  question: string, preset: string, rubric_version: string,
  ratings: { dimension: string, weight: number, rating: number | null,
             reason: string, examples: Span[] }[],
  score: number | null, rated_weight: number, strengths: Feedback[],
  improvements: Feedback[], rewrite: string, plan: string[], follow_up: string
}
type Tier = "free" | "standard" | "advanced"
type AnswerPoint = {
  question: Span | string, point: string, evidence: Span[],
  coverage: "answered" | "partial" | "unaddressed" | "unclear", explanation: string
}
type CrossCheck = Span & {
  tracks: ("audio" | "video")[], original: string, suggested: string,
  reason: string, review: "pending" | "accepted" | "rejected" | "unclear"
}
type VisualCheck = {
  claim_id: string, frame_sec: number, labels: string[], values: string[],
  units: string, period: string, calculation: string,
  match: "consistent" | "conflict" | "inconclusive"
}
type SpeakerQuote = Span & {
  speaker: string, original: string, language: string, context: string,
  event_time: string | null, confirmed: true
}
type Report = {
  schema_version: "1.1", measurement_version: string, duration_sec: number,
  tier: Tier, answer_points: AnswerPoint[], cross_checks: CrossCheck[],
  visual_checks: VisualCheck[], skipped_checks: string[],
  languages: string[], transcript: Segment[], warnings: string[],
  quality: Measure[], metrics: Measure[], changes: Measure[]
} & (
  | { mode: "practice", coaching: Coaching | null }
  | { mode: "political", claims: Claim[], comparisons: Comparison[], speaker_quotes: SpeakerQuote[] }
)
~~~

Use Pydantic as the canonical schema and generate client types from OpenAPI. Validate finite numbers, ordered spans within duration, coverage from 0 to 1, ratings from 0 to 4 and source requirements. Only checked claims have verdicts. Keep personal annotations outside the server contract.

## 10. Privacy and operational safeguards

- Practice is for self-coaching by adults. Use authorized public clips for political analysis. Ask users to confirm permission and avoid private bystanders. Exclude minors, recruiting decisions, employee surveillance, policing and biometric identification.
- Keep biometric measurements local and never store facial templates. Before an Astra request show the exact text, measurements, evidence or excerpt to be sent. Require separate consent for search and for each selected media track. Never send private notes or raw landmarks.
- Trim and re-encode selected tracks in the browser, remove metadata and preview the actual payload. If safe trimming fails, skip the check. Validate tracks, size, duration and approval on the server. Use application-managed media reads, avoid persistent provider uploads, disable response storage and discard temporary excerpts on every exit path. Disclose provider retention separately. Cancellation cannot recall data already sent.
- No database, account or persistent upload store in the initial design. Remove temporary files in a finally block and sweep abandoned workspaces after crashes. Expire review and completed jobs after 30 minutes of inactivity. Bound running time separately. Stop workers on cancellation. Do not promise deletion from external services. Disclose provider handling before submission.
- Log only opaque IDs, stage timings, error codes and aggregate usage. Exclude filenames, tokens, content and search text. Keep API keys server-side. Bind local services to loopback. Never expose a shared key through a public demo. Restrict origins, limit requests, cap decoded frames and isolate media processing.
- Treat transcripts, imported JSON and retrieved pages as untrusted data. Ignore embedded instructions, sanitize displayed text, restrict source links to safe web URLs and prevent retrieval of private network resources. Never execute model-generated code.
- A single process owns the job map. Restarts lose jobs. For multiple replicas, introduce a shared queue and expiring result store with a revised retention notice. Long-term history and accounts remain optional future work.

## 11. Repository and configuration

Proposed layout. The specification is the starting artifact.

~~~text
frontend/src/
  pages/         Start, Record, Review, Processing, Results, Compare
  components/    Player, Waveform, Transcript, ClaimCard, Sources, Coach, Timeline
  lib/           api, generated-types, recorder, export, i18n
backend/app/
  main.py        routes and authorization
  jobs.py        in-memory state, cancellation and cleanup
  pipeline.py    stage orchestration
  media.py       decoding, sampling and quality
  speech.py      recognition, alignment and speech metrics
  vision.py      face, pose and gesture measurements
  changes.py     within-recording comparisons
  coaching.py    questions, rubric and suggestions
  claims.py      extraction, calculations and consistency
  evidence.py    retrieval, citation checks and verdicts
  schemas.py     API and report validation
backend/tests/   fixtures, unit and integration tests
backend/Dockerfile
frontend/package.json
docs/
README.md
~~~

Example configuration. Empty provider settings require deployment-specific choices.

~~~dotenv
# backend only
TRANSCRIPTION_PROVIDER=faster-whisper
TRANSCRIPTION_MODEL=base
OPENAI_API_KEY=
OPENAI_MODEL=gpt-6.3-astra
SEARCH_PROVIDER=tavily
TAVILY_API_KEY=
TAVILY_SEARCH_DEPTH=basic
MAX_SEARCH_REQUESTS_PER_JOB=10
ALLOW_PAID_SEARCH=false
MAX_VIDEO_SECONDS=300
MAX_VIDEO_MB=200
JOB_TTL_MINUTES=30
MAX_CONCURRENT_JOBS=1
MAX_CLAIMS_PER_JOB=10
ALLOWED_ORIGIN=http://localhost:5173

# frontend public configuration
VITE_API_URL=http://localhost:8000
~~~

Never commit secrets. Build the backend image with FFmpeg and pinned model assets. Benchmark CPU, peak memory, upload limits, timeout and cold starts before selecting a hosting plan. Where an upload exceeds a proxy limit, upload directly to the authenticated backend.

## 12. Cost and reliability

**Only paid service.** Each operator supplies their own OpenAI key for GPT-6.3 Astra (gpt-6.3-astra) via the [Responses API](https://developers.openai.com/api/docs/quickstart). Use it for question generation, coaching, claim extraction, consistency comparison and evidence synthesis. Advanced also uses approved excerpts for transcript and visual checks. Restrict media reads to this model and disable any separately billed tools. Never enable paid search tools, hosted transcription, another model or a paid fallback. The MIT license covers project files. Third-party services, dependencies and model weights retain their own terms.

**Free mode.** Without a key or consent, support manual questions, a STAR checklist, local transcripts and measured feedback. Label unavailable AI sections. Run media stages sequentially on low-memory systems. Test with mocked responses in CI and require explicit opt-in for live tests.

**Search.** Only send approved public queries to Tavily. Use a free account with pay-as-you-go disabled. [Tavily pricing](https://docs.tavily.com/documentation/api-credits) lists 1,000 monthly credits and one credit per basic search. Count retries toward the per-job cap. If no key or quota remains, allow manual evidence review and mark searches skipped. Never substitute model memory for evidence.

**Cost controls.** Before generation, show an estimated cost from current [model rates](https://developers.openai.com/api/docs/models/gpt-6.3-astra). Bound input, output and calls per job. Count follow-ups, retries and reasoning usage. Batch unique claims with evidence IDs and validate citations against retrieved passages. Track actual token usage without logging content. Stop on exhausted budget and return partial results.

## 13. Delivery plan and acceptance tests

| Phase | Deliverable | Acceptance check |
|---|---|---|
| 1 | Foundation | Upload and play a valid clip. Reject invalid inputs and verify cleanup on error, cancellation and expiry. |
| 2 | Interview loop | Generate or enter a question, record or upload an answer, review timestamps, receive grounded feedback and retry. |
| 3 | Political analysis | Review a public quote, check numbers, inspect working citations and compare earlier statements. |
| 4 | Delivery analysis | Synchronize speech, facial movements, quality and change markers. Skip unreliable measurements. |
| 5 | First release | Ship both workflows with Free and Standard, question coverage, confirmed speaker quotes, dashboard and JSON export. |
| 6 | Localization | Validate Sinhala and mixed speech with native speakers, including numerals, fillers, translations and local evidence. |
| 7 | Extended coaching | Add upper-body gestures, all communication presets, practice plans, PDF and previous-report comparison. |
| 8 | Advanced | Verify limited media reads, reviewer-approved corrections, visual comparisons and cost controls. |

### Release checks

- Test both workflows across all three tiers. Assert zero OpenAI calls in Free, zero outgoing media in Standard and only approved tracks and intervals in Advanced. Reject every other paid model and paid search. Test expired consent, missing keys, quota exhaustion and cancellation.
- Test the two-part question in section 6.1, a missing question, a cropped chart, the 8% to 6% example and a 4.5 versus 45 transcription error. Confirm rejected corrections preserve the original and accepted ones invalidate stale results.
- Verify that quoted, hypothetical, negated and historical feelings never become present-state labels. With no self-report, require the explicit missing-evidence message. Check UI, exported reports and model outputs.
- Use consented or synthetic fixtures covering accents, low light, glasses, noisy audio, camera cuts, side views, long silence and multiple speakers. Measure transcription and timestamp errors, filler precision and recall, pause boundaries and usable visual coverage by language and recording conditions.
- Have reviewers independently grade practice examples. Compare rubric agreement, check cited timestamps and reject rewrites that invent credentials. Confirm that an unanswered question differs from an inaudible recording.
- Test supported, contradicted, mixed, missing-context, superseded and unresolved claims. Include conflicting records, duplicate articles, quotation attribution, unavailable sources, revised statistics and denominator errors. Manually audit citation relevance and verdict agreement.
- Hold the reviewed quote, context and evidence fixed while varying delivery. Verify that claim inputs and verdicts remain independent of facial and audio measurements. Check that reports contain no inferred mental states or deception labels.
- Test screen-reader navigation, keyboard seeking, mobile layouts, Sinhala font rendering, export round trips and incompatible report versions. Verify that private annotations, raw media and tokens never appear in default exports.
- Exercise provider outages, interrupted downloads, malicious document instructions, oversized uploads, job isolation, worker restart and cleanup. Record benchmark results and agree release thresholds before enabling unvalidated metrics.
