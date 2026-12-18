# SpeakLens AI

Practice an interview on your own or check a public statement against its sources.

**Status** — All eight phases of the [v1.1 specification](docs/SpeakLens_AI_Technical_Doc.md) are implemented: interview and speaking practice with eight presets, political statement review with cited verdicts, delivery, face and upper-body measurements, Sinhala and mixed-language support, PDF and JSON reports, and the Advanced mode for approved audio/video excerpts. Sinhala measurements, gesture and nod thresholds stay labeled provisional until they are validated.

## Behavioral and communication profile

After analysis open **Profile** in either mode. Confirm speaker turns in statement mode or select the relevant answer in practice mode. The speaking estimate uses those selections. The face, voice and body summaries cover the recording and may include other people. No face recognition links different shots. Select a key moment to replay it.

**Export** validates both formats locally. Choose **Save as PDF** in the print dialog or download JSON to compare up to five earlier profiles for the same speaker. The full transcript is opt-in for each recording. Quotations, reviews, selected timestamps, reviewer-supplied names and summary measurements can still be sensitive. Importing a prior JSON sends it to the local validator. Only its snapshot is added to the new report. Older v1.1 reports without a profile can still be opened in Overview.

See the [real-video evaluation](docs/accuracy-check.md) for the tested conditions, missed detections and reproduction steps. Run the frontend checks with `node --experimental-strip-types --test frontend/tests/*.test.mjs`.

## Quick start

Install Python 3.11, Node.js 22.12+ and FFmpeg with ffprobe on PATH. From the repository root in PowerShell run the following commands.

```powershell
py -3.11 -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend/requirements-speech.txt
.venv\Scripts\python.exe backend/setup_speech.py
npm --prefix frontend ci
npm --prefix frontend run build
.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

On macOS/Linux use `python3.11` and `.venv/bin/python` instead of the Windows executables. Open [the studio](http://127.0.0.1:8000). For frontend development run `npm --prefix frontend run dev` in another terminal and visit http://127.0.0.1:5173. The dev server proxies /api to port 8000.

No keys are needed for local checks. For search only, copy `backend/.env.example` to `backend/.env` if absent, set TAVILY_API_KEY from a free account with pay-as-you-go disabled, then restart the backend. Each confirmed Basic query uses a credit. Never commit credentials. Keep this single-process prototype on loopback.

The speech setup downloads the multilingual Whisper base model once into the ignored project cache. For manual transcripts install `backend/requirements.txt` instead and skip model setup. English, Sinhala, mixed Sinhala-English and automatic recognition are available with the model. Check wording and numbers, especially for mixed-language speech. Run `.venv\Scripts\python.exe -m pytest -q backend/tests` for FFmpeg fixtures and mocked provider tests. Inputs are limited to playable MP4, MOV or WebM with audio, 200 MB and five minutes. Quiet intervals use a sound threshold and do not identify speakers. Recording requires camera and microphone permission.

## Interview report card

A practice upload opens on the **Report card**. The main tabs are Report card, Transcript, Self-review, Progress and Export. **Measurement details**, at the right of the tab bar, adds the measurement tabs: Speaking quality, Face, Voice, Body, Timeline, Answer coaching, Answer relevance, Language check and Technical details. The face mesh and its measurement labels always show on the video; turn them off under **Measurement details → Face**.

- **AI scores** (Standard or Advanced). Select **Check the cost**, approve, then **Score my answer**. Astra receives the transcript and measurements only: per segment pace, filler words, repeats, long pauses, possibly unclear words, eye contact share, look-away seconds, gestures, posture shifts and nods. Your video, audio and face data are never sent ([backend/app/scorecard.py](backend/app/scorecard.py)).
  - **Scoring.** Astra scores every transcript segment from 0 to 100 for eye contact, body language, voice and fluency, and answer content. A score is left empty where a segment has no evidence. Each category score is the duration-weighted mean of its segment scores. The overall score is the mean of at least two category scores.
  - **Notes.** Each **Fix these** or **Keep doing** note must cite a local measurement event or an exact quote. Its time comes from that event, so the replay button always opens a real moment. Notes that fail this check are dropped, and the card says how many.
  - **Without AI.** Free mode, a missing key or a failed request shows the measurements without scores.
- **Live coach.** While the video plays, the panel beside it shows the score so far, meaning the scores of the segments already played, as a ring, a line graph and four category bars. Moments to fix or keep appear as they happen. Without AI scores it shows eye contact, pace, fillers and look-aways so far.
- **Live cues while recording.** Under **Record**, **Live cues while recording** is on by default. While you answer, one short cue at a time appears over the camera preview: *Move into the frame*, *Look at the camera*, *Speak a little louder*, *Slow down a little*, *Lift your head*, *Straighten your head*, *Move to the centre*, or *Keep going, or wrap up* after a 5-second silence. A cue appears only after its condition has lasted 1.5–3 seconds, and the most important one wins. A strip under the preview shows eye contact so far, voice and pace. Everything runs in the browser ([frontend/src/cues.ts](frontend/src/cues.ts)): the face mesh uses the recording analysis's camera-facing rule, and loudness comes from the microphone. There is no live transcript, because that would send audio away. Pace is therefore estimated from loudness peaks, about one per syllable. On the 4-minute podium speech these peaks found 85% of the transcript's syllables, and 15-second pace estimates were within about 35 words a minute. That is why the pace cue only appears above about 220 words a minute. Loudness is judged against the background noise, because browsers apply automatic gain. All thresholds are provisional. The report card measures pace from the transcript afterwards.
- **Measurements.** *Eye contact* is the share of readable time facing the camera, which is approximate. *Looked away* lists periods of 2 s or longer away from the camera. Blinks shorter than 0.6 s do not split a period. *Possibly unclear words* are words the recognizer gave less than 40% confidence, leaving out fillers and common short words. They are a hint to replay, not a pronunciation verdict.

## Speaking practice and costs

1. Choose a **Practice type**: job interview, business presentation, public speaking, academic presentation, news report, casual conversation, debate or product pitch. Each preset has its own audience, prompts, self-review checklist and rubric weights (rubric 1.0). A pitch is checked for a clear request and a debate for an answer to the opposing argument. For interviews, customize the role, level and question type, choose a local question or enter your own. Record or upload an answer. Local recognition, replay, WPM and the self-review checklist (STAR for behavioral interviews) work without OpenAI.
2. For optional **Standard** coaching set OPENAI_API_KEY in backend/.env and restart the server. Choose Standard before uploading. Review each timestamp, edit recognition mistakes and uncheck excerpts you want excluded. Only checked text, timing, question and interview settings are included in the Astra request. Private notes never leave the page.
3. Select **Estimate cost**. The estimate runs locally. A separate checkbox and **Get coaching** confirm a five-minute, single-use quote. Changing the selection requires another preview. The server checks the remaining budget using the prompt byte length plus framing allowance, the cache-write rate and 1,800 maximum output tokens. A request is blocked if this conservative reservation would exceed the limit.
4. The default is 20 US cents per upload, capped at 30 cents by default via MAX_VIDEO_COST_CENTS. Each upload has its own in-memory ledger, capped at three attempts. Reusing an identical reviewed request costs nothing within that job. Unknown usage blocks further requests. No automatic retries. **A new upload resets the limit, even for the same file. This is not an account-wide spending cap.**
5. The usage receipt applies [Astra standard short-context rates](https://developers.openai.com/api/docs/models/gpt-6.3-astra) to reported input, cached reads, cache writes and output including reasoning. It is a calculation, not an invoice. Check the provider dashboard for actual charges. The estimate assumes 1,100 output tokens and approximately three input bytes per token. Pricing changes require updating backend/app/coaching.py.
6. Download JSON before retrying if you need the full report. Select **Include the transcript** to include the original transcript and your edits, including unchecked passages. Treat it as private. Select **Try this prompt again** or choose the follow-up. Compare in the same tab, or import earlier v1.1 reports under **Overview**. Reports expire after 30 minutes of server inactivity, and the browser loses unsaved work on refresh.

## Delivery analysis

The tabs below playback include **Technical details** for recording quality and **Timeline** for change markers. Measurements run on this computer and never feed claim verdicts or coaching scores.

- **Voice and speech** use NumPy only. Pace, pauses over 0.7 seconds, fillers and repeats need word timestamps from the offline speech model. Pitch, level, clipping and noise come from the audio. Filler counts may be incomplete because the recognizer can omit “um”.
- **Picture quality** checks lighting, overexposure, blank frames, sharpness and suspected edits at 5 frames per second. Select **Audio-only analysis** to skip the picture.
- **Face and head** measurements are optional. Install them once with `.venv\Scripts\python.exe -m pip install -r backend/requirements-vision.txt` (or `uv pip install --python .venv\Scripts\python.exe ...` when the venv has no pip), then `.venv\Scripts\python.exe backend/setup_vision.py`, which downloads the MediaPipe Face Landmarker (about 4 MB) and Pose Landmarker lite (about 6 MB) models into the ignored cache. Pass `face` or `pose` to fetch only one. Without them, those metrics show as unavailable. Landmarks are discarded after each frame. Camera-facing time is approximate, nod-like movements are counted from head pitch, and blink counts stay disabled until validated.
- **Upper body and gestures** need the Pose model. They report how long shoulders and hands are in frame, hand movements per minute (only with 20 seconds of visible hands), repetitive hand motion, shoulder movement in shoulder widths per second and posture shifts. Gestures are described, never scored, and never labeled as nervous or confident.
- **Change markers** compare 15-second windows (5-second stride) with the same recording’s median, using provisional minimum changes. Clips shorter than 35 seconds, or shots split by edits, show raw values only. No combined stress score exists, and no signal is labeled as an emotion.
- **Live analysis** stays level with the video on desktop and moves beneath it on narrow screens. Select a row to open its details. The speech row uses transcript timing and confirmed interviewer or speaker roles when available. A question is only a possible listening interval. The app does not identify a visible person as the active speaker. The professional delivery row opens Speaking quality. In political review the evidence row follows the statement at the playhead, falling back to a labeled clip summary between claims.
- **Face** shows the browser mesh, approximate gaze and head angles, mouth movement, eyelid state and all available live blendshape scores on a 0–100 scale. The live eyelid state uses the same landmark rule as the recording analysis ([frontend/src/eyelid.ts](frontend/src/eyelid.ts)). It learns the usual opening from the frames already shown within ±10 s, so it reads *Learning* for the first few seconds and after a jump to an unseen part. With **Label measurements on the video** on, a single usable face also gets the measurement geometry drawn on it: the six eyelid points and two lid gaps per eye (green when open, amber when closed), the direction the head points, an estimated eye direction, and brow or lip outlines in amber while their score passes the recording's threshold. A card beside the face shows the head angles, gaze and all 12 movement scores with this recording's thresholds ([frontend/src/faceSignals.ts](frontend/src/faceSignals.ts)). Only eyelids and head angles come from geometry. The other scores come from the face model. Local processing samples 12 movement signals at 5–20 fps depending on clip length and source frame rate. These recording summaries use the model's 0–1 scale. Dark or tiny faces and frames with several faces are excluded from movement intervals. Eyelid closure comes from six eyelid landmarks per eye: the share of the eye's usual opening (median over ±10 s) that is lost, averaged over both eyes. An interval starts at 0.40 and ends below 0.30, and a single frame is enough, so blinks appear. For brow raising and lowering the threshold is the larger of the clip median plus 0.15 and 0.20. Other signals keep the larger of the clip median plus 0.22 and 0.35. These intervals must last at least 0.15 s. Intervals end when the score drops 0.10 below the threshold, the shot changes or usable tracking stops. One- or two-frame landmark jumps (the box moves over 0.12 face heights from its neighbours' median) are dropped. Head angles and gaze are also skipped there, and gaze is skipped while the eyes are closed. Thresholds are provisional. Partial closures can be counted. See [the accuracy check](docs/accuracy-check.md). Speech and gap comparisons require word timing and at least one second of usable observations per group.
- **Timeline** combines the waveform, facial movements, body movements, speech and changes. Click a marked interval or a chart to replay it. Open **Voice**, **Body** and **Technical details** for full measurements and recording checks. The mesh and per-frame blendshapes are never exported. Exports include change markers but omit individual facial intervals. Audio-only mode skips both the browser overlay and local visual measurements.

## Professional delivery and evidence

- **Speaking quality** starts with a local timing estimate for at least 24 recognized words spanning 12 seconds. It uses pace consistency (10), filler and repetition frequency (15) and continuity across pauses (5), scaled to 100. Confirm speaker turns to remove questions and quotations. Timing follows original word timestamps even when text is corrected. The weights and grade thresholds are provisional, and the panel explains the formula. A score describes the selected recording only.
- **Language review** in Standard or Advanced political mode is optional. Under **Claims & sources**, confirm the speaker, then choose **Estimate claims + speaking review** or **Estimate speaking review**. Check the cost and approve the text before it leaves this device. Combined extraction reserves up to 2,600 output tokens. Ratings require a verbatim speaker quote. They add clarity (20), structure (15), audience vocabulary (10), relevance and directness (15), and examples or attribution (10). Combined scores require clarity, relevance and at least 75% of the total weight. Practice mode uses the selected preset after a valid coaching review. Neither face data nor truth verdicts affect these scores.
- **Local claim suggestions** identify figures, years, names and reporting phrases after speaker confirmation. Review the draft wording before adding it. If an earlier statement was supplied, the consistency panel can suggest related passages. Text and number overlap help locate evidence but cannot establish support. Each edited public query needs confirmation. Only retrieved page text can support a verdict. The **Evidence** row opens statement details and **Inspect** opens the corresponding claim and quotes. A reopened or edited claim loses its previous verdict.
- Run the scoring tests with Node 22.12+ using `node --experimental-strip-types --test frontend/tests/assessment.test.mjs`. On Windows with MediaPipe installed, use `.venv\Scripts\python.exe -m pytest -q -s backend/tests` to avoid native logging issues with output capture.

## Speech review

Political statements open on **Speech review**, next to **Fact-check**, **Quotes**, **Transcript**, **Progress** and **Export**. Every other tab is behind **Measurement details**. The face mesh and its measurement labels always show on the video.

- **While it analyses:** play the video straight away. The browser shows the voice level, an approximate pace and how often the face is turned to the camera. The text appears as each part finishes transcribing. Scores follow when the analysis is done.
- **Live review:** while the video plays, the panel beside it shows gestures, pace, fillers and possibly unclear words so far. After scoring it also shows the delivery score so far and its graph. Each claim's verdict appears when the claim is spoken.
- **Delivery scores (Standard):** after you confirm the speaker's turns in Fact-check, AI scores **Professional delivery**, **Body language** and **Message clarity** for those turns only. It lists strong and weak moments, each with a moment to replay. Eye contact is not scored, because speakers address the room. The scores never judge whether a claim is true, or a speaker's honesty, emotions or politics. You see the cost first, and the request sends only the speaker's text and the measurements.
- The card also sums up the claim verdicts and the speaker's saved quotes.

## Political statement analysis

1. Choose **Political statement**, upload an authorized public clip and confirm permission. Enter the speaker, recording date and any earlier statement. These details stay unverified.
2. Mark each passage as speaker, interviewer, quoted material or excluded, then select **Confirm speaker turns**. The server checks stated calculations locally, for example “from 100 million to 80 million, a 40% reduction” implies 20%. It understands lakh, crore and Sinhala scale words such as මිලියන and කෝටි. An arithmetic conflict does not show the underlying amounts are wrong.
3. Add claims from speaker passages, or in Standard estimate and approve AI extraction. Opinions, predictions and personal accounts stay outside factual verdicts.
4. Send an edited public query to Tavily and select page passages. Snippets alone never count as evidence. Identical passages from different sites count as one source.
5. Highlight the exact words in a passage and record a verdict. The server rejects quotes that do not appear in a retrieved passage, verdicts whose stance does not match, and *outdated* without a conflicting source dated before the recording. High strength needs two independent publishers. Standard can propose verdicts under the same rules.
6. Under **Consistency** compare two passages or the earlier excerpt as changed policy, changed circumstances, differing definitions, unresolved or no conflict. Download JSON to keep claims, sources, calculations and comparisons.

## Sinhala and mixed-language support

Choose **Speech language** (Auto, English, සිංහල or සිංහල + English) and, separately, the language for coaching and evidence explanations. Mixed speech detects the language per segment. Quotes always stay in their original script, and translations are stored in a separate field.

- **OpenAI transcription (optional).** The offline model finds little or no Sinhala text. In a 30 s test clip it found none. For political statements in Standard or Advanced with Sinhala or mixed speech, you can tick **Transcribe the Sinhala speech with OpenAI**. This sends the **audio** to OpenAI's `gpt-transcribe`, at about $0.0045 a minute, shown before you start and counted toward the upload's spending limit.
  - `gpt-transcribe` gives no timestamps. Instead, the voice detector bundled with faster-whisper cuts the speech into phrases of about 6–15 s at short pauses, and each phrase is transcribed on its own. Phrase times are measured; word times inside a phrase are spread by word length and are estimates. Word confidence comes from the returned token probabilities.
  - The API does not accept `si` as a language code, so the language is named in the prompt.
  - If a request fails, the app falls back to the offline model and says so.
- **Numbers.** Sinhala number words such as විසිපහ (25), දෙදහස් විසිහතර (2024), පනස් දහසක් (50,000) and හතර දශම පහ (4.5) are read as digits for arithmetic checks, along with lakh, crore and මිලියන. Words that are also ordinary words, such as එක, are converted only next to a scale, currency or percent.
- **Speech measures.** Sinhala words carry suffixes, so the Voice tab also shows an approximate syllable rate. Filler candidates include මේ, ඉතින්, අර and ඒ කියන්නේ, and they count only when set off by a pause or comma.
- **Local evidence.** Under each claim, **Other spellings** suggests digit and English wordings, such as 100 million for මිලියන සියයක්, computed on this computer. **Prefer Sri Lankan sources** adds Tavily's Sri Lanka country boost at no extra credit. Each source shows its script and whether it is a .lk site.
- **Language check tab.** Lists numbers, dates, negations and names the recognizer was unsure of, every Sinhala number reading and every filler, each with replay. Native speakers mark them correct or wrong, add missed fillers and download *validation notes*. These notes contain the transcript and are separate from the report.

None of these Sinhala measurements is validated yet. The app labels them accordingly until a native-speaker benchmark passes. To summarize collected notes run `.venv\Scripts\python.exe backend/validate_language.py <folder> --markdown results.md`. It reports word and character error rates, filler precision and recall, and number accuracy by language, counting only native reviewers. It compares the results with the provisional thresholds in backend/validation/thresholds.json. Meeting a threshold enables nothing automatically. Change `VALIDATION` in backend/app/lang.py only after the team agrees the thresholds and reviews the results.

## Advanced: approved excerpts, corrections and visual checks

Choose **Advanced** before uploading. Everything in Standard still works, and two tabs are added.

- **Cross-check.** Pick an interval of up to 30 seconds, for example from the uncertain numbers, names and negations listed under Language check. Give permission separately for its sound and its still frames (1–12). The browser cuts the excerpt from your local file: frames as JPEG at most 768 pixels wide, sound as mono 16 kHz WAV. **Prepare excerpt** shows exactly what would be sent, then **Estimate cost** and a checkbox approve it once. The server rejects frames or sound outside the approved interval or tracks, and an approval cannot be replayed or reused for different content. The full recording is never sent.
- **Corrections.** Astra's suggestions appear beside the original recognition with their interval, source (spoken words, on-screen text or caption) and reason. Nothing changes until you accept one. Rejected or unclear suggestions keep the original. An accepted correction updates the reviewed transcript, keeps the original recognition and timing, resets claims quoting that passage to pending, recomputes stated arithmetic, and withholds earlier coaching from the report until you request it again.
- **Visual check** (Political, every mode). Match a claim to a chart, slide, document or caption: note the frame time, labels, printed values, units and period, then confirm that units are visible, axes are complete, labels are readable and the series matches. Anything unconfirmed gives *inconclusive*. The comparison is local, for example 8% to 6% is a fall of 2 percentage points or 25% relative, which conflicts with a spoken “50% reduction”. In Advanced, Astra can read frames around that time and propose the fields for you to check. The slide itself may still be wrong, and the result never changes the claim's verdict.
- **Cost controls.** Excerpts share the per-upload limit (default 30 cents) and a cap of five Astra requests per Advanced upload. The reservation counts the text, a fixed allowance per frame and per second of sound, and the maximum output. Identical excerpts reuse the saved reading at no cost.

## Practice plans, comparing attempts and PDF

- **Progress.** Every attempt that gets AI scores is saved in this browser's local storage, up to 50 attempts. The entry holds the scores, the question or speaker name, and the pace. No transcript, video or audio is saved. The **Progress** tab shows how each category changed since the last attempt in the same mode, a chart of the overall score by attempt, and a table of every attempt. **Clear history** deletes the saved attempts. Exported reports also carry the AI scores in the profile snapshot.
- **Question bank.** For job interviews, pick a common question from the list under the question box, such as strengths, weaknesses or *why should we hire you*, or type your own. There are 10 general, 8 behavioral and 7 technical questions in English.
- **Practice plan.** Under **Overview**, select **Make a plan from this attempt**. Up to four steps come from your answer-relevance marks, the self-review checklist, the time target, and English pace, fillers, pauses and repeats. Each step names its reason. Standard coaching can add Astra's own plan, labeled as such. The plan is not a score.
- **Compare reports.** Under **Measurement details → Profile & compare**, import up to five earlier v1.1 reports at once. Columns are sorted by date and show practice type, duration, pace, pauses, fillers and camera-facing time. Rubric scores and dimension ratings are compared only when the preset and rubric version match. Reports made with another measurement version are flagged.
- **PDF.** **Validate and save as PDF** in the Export tab checks the report on the server, then opens the browser's print dialog. Choose *Save as PDF*. The PDF opens with the report card or speech review, with scores, what to fix and what to keep, each with its time. It also contains methodology, limitations, rubric version, timestamps, the practice plan and clickable sources. The browser shapes Sinhala text with an installed Sinhala font (Noto Sans Sinhala, Nirmala UI or Iskoola Pota) and embeds it in the file.

## Dashboard and reports

After processing, both workflows open a tabbed dashboard. The video, a speech-level waveform and the transcript share one playhead: select a word, a chart or the waveform to replay that moment.

- **Overview** summarizes the attempt. Practice shows pace, pauses, fillers and the rubric. Political shows claim, evidence, arithmetic and quote counts, which are never a score for the speaker.
- **Answer relevance** splits a compound question such as “How much will it cost and when will it start?” into requested points. Mark each answered, partial, unaddressed or unclear and select the answer span that shows it. A point marked answered or partial without a span exports as unclear. In Standard, Astra proposes coverage under the same rule and you accept each proposal.
- **Speaker's own words** (political) finds first-person statements about fear or pressure and flags negated, hypothetical, attributed and past wording. A quote is kept only after you confirm the attribution, event and time reference. It shows the question before it and any nearby edit. If none is found, the panel says “No direct statement about feelings found in this clip.”
- **Export** checks the report against schema 1.1 on the server before download. The transcript is excluded unless you include it. Private notes, tokens, face landmarks and media never enter the file. Reports with another schema version are rejected on import instead of being guessed.

Both workflows show observable changes in speech and movement separately from factual findings. Facial movements and vocal changes cannot establish fear, stress, deception or intent. Developers can regenerate frontend/src/generated-types.ts from the Pydantic schema with `.venv\Scripts\python.exe backend/gen_types.py`.

## What will it cost?

| Capability | Service | Key and cost |
| --- | --- | --- |
| Recording, transcription and measurements | Browser, FFmpeg, faster-whisper, MediaPipe and local audio libraries | No service key or API charge |
| AI coaching, claim analysis and excerpt readings | [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) | Your own OpenAI API key, billed by usage |
| Public evidence lookup | [Tavily Basic Search](https://docs.tavily.com/documentation/api-credits) | Optional personal key, free quota only |

Processing modes differ by workflow.

- **Free** keeps recordings local and offers measurements and manual review.
- **Standard** adds Astra interview coaching, claim extraction and proposed verdicts from passages you select.
- **Advanced** adds the Standard text checks plus Astra readings of short excerpts you approve, one at a time. Audio is billed at about 20 input tokens per second; each still frame is reserved at 1,000 tokens because image sizing for gpt-6.3-astra is not published.

Optional public search sends approved queries to Tavily. Keep pay-as-you-go disabled on the account. The review panel reuses successful searches within one recording after normalizing case and whitespace. Rephrased claims are not automatically merged.

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md). You can review the design without installing software or purchasing API credits. Never include credentials or private recordings in issues or pull requests.

## License

[MIT](LICENSE). Third-party services, dependencies and model weights have their own terms. This repository does not include hosted API access.
