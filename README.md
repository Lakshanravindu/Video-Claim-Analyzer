# SpeakLens AI

Use **Political Analysis** to replay a public speech and compare selected statements with sources. Use **Interview Coach** to rehearse a job interview, replay specific moments and record another answer.

## Run locally

Use Python 3.11, Node 22.12+ and FFmpeg with ffprobe on PATH. From the repository root in PowerShell run

```powershell
py -3.11 -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend/requirements-speech.txt -r backend/requirements-vision.txt
.venv\Scripts\python.exe backend/setup_speech.py
.venv\Scripts\python.exe backend/setup_vision.py
npm --prefix frontend ci
npm --prefix frontend run build
.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8013 --no-access-log
```

Open [SpeakLens](http://127.0.0.1:8013). Upload an MP4, WebM or MOV with audible sound or record locally. The defaults are 200 MB and 30 minutes. Longer recordings may need compression. Camera and microphone permission are required for recording.

## Use the studio

**Political Analysis** starts playback when you analyze. While the local transcript is being prepared, watch the live voice trace and face labels. After processing, replay to see subtitles, pace and timing scores. Select a statement, correct its wording and confirm speaker passages. Add only the claims you want to check. Review the search query before sending. Open Report for PDF or JSON.

**Interview Coach** lets you choose a role, level and question. Paste an optional job description and choose Ask about this role to use the first responsibility. Read the question aloud before recording. Check Feedback and replay moments under Mistakes. Use Practice to repeat the answer. Progress tracks scored attempts in this browser.

**Facial expressions** are available in both workflows with video measurements enabled. Select Expression to pause and review the cues, then select a timestamp to replay. Open the guide for possible interpretations of smile patterns, facial tension, a serious or surprised appearance and crying-like movements. These are provisional descriptions of the visible face. They cannot establish stress, happiness, sincerity, staged crying or deception. They never change scores or claim checks.

Select Sinhala or English explanations in the recording settings. The interface and some local feedback remain in English. Speech recognition can mishear names and numbers.

## Privacy and costs

Initial processing runs locally. Keep the service on loopback. The optional settings in `backend/.env.example` include `OPENAI_API_KEY` for AI reviews and `TAVILY_API_KEY` for search. Restart the server after changing settings. The default model budget is 50 US cents per recording. Search credits are separate. Review each quote before approval. A pronunciation request includes the approved sound excerpt and target word. Text review can include your question, role, reviewed transcript, timing and summary measurements. Exports can contain identifying quotes, even with the transcript unchecked.

[Requirements](docs/PRODUCT_REQUIREMENTS.md) · [Architecture](docs/ARCHITECTURE.md) · [Scoring](docs/SCORING_SYSTEM.md) · [Fact checking](docs/FACT_CHECKING.md) · [Validation](docs/ACCURACY_TESTS.md) · [Implementation](docs/IMPLEMENTATION_PLAN.md)
