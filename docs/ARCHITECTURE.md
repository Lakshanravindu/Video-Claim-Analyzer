# Runtime architecture

The React studio owns the file URL and playback clock. FaceOverlay draws the live mesh and labels in a canvas. LiveWhileAnalyzing samples playing audio and receives partial transcript segments from the local job. After measurement, Focus reads the current segment, running delivery estimate, body events and cited decisions. Seeking recomputes the visible history.

FastAPI keeps jobs in memory with a bearer token. FFmpeg decodes a temporary local file. Whisper supplies words and times. The movement pipeline reduces landmark geometry and model outputs to timed observations. The browser and offline tracker sample different frames. Transcript and video analysis can finish after playback ends. Replaying reuses the local results.

The report validator uses backend/app/schemas.py. Run `.venv\Scripts\python.exe backend/gen_types.py` after modifying the schema. Report export uses the local validator, browser printing and JSON download. Older API routes remain for compatibility. Browser history stores scored attempts. Server jobs expire after inactivity.

## Facial expressions

The browser preview uses a provisional 0.45 cutoff on single-frame model scores with one tracked face and head angles under 30 degrees. Once processing finishes, expressions.ts intersects recorded movement intervals relative to the clip baseline. It requires 200 ms of overlap, or 450 ms for lowered brows alone. Preview and replay can differ. Turning off the mesh leaves recorded events available. Measurements can miss sustained poses, confuse articulation with smiles, or show a cutaway face. The report selects the first occurrence per pattern within the existing 12-moment limit. Expression rules are independent of scoring and fact checks.

These are exploratory cues with no validated emotion or authenticity accuracy. See [Barrett et al. on context](https://pubmed.ncbi.nlm.nih.gov/31313636/) and [research on smiling and eye movement](https://pmc.ncbi.nlm.nih.gov/articles/PMC7193529/).
