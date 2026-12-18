# Same-video retest

The baseline is measurement v1.0. The repeated runs used the existing v1.1 tracker with the original hashed files and labels. The UI redesign did not change its thresholds. [Numeric retest](../backend/validation/retest.json) · [Earlier results](../backend/validation/movement_results.json) · [Methods and labels](accuracy-check.md)

| Check | v1.0 | v1.1 retest |
|---|---:|---:|
| Foreground count, tuning times | 82/99 | 82/99 |
| Foreground count, additional times | 43/50 | 43/50 |
| Eyelid closure, sampled times | 0/3 | 3/3 |
| Brow lowering, sampled times | 3/6 | 6/6 |
| Lip corners raised, sampled times | 6/6 | 6/6 |
| Eyelid events, solo development clip | 1/19 | 19/19 |
| Eyelid events, Daraz labeled intervals | 0/12 | 12/12 |

The Daraz check covers four ten-second intervals. Thirteen intervals were detected, with one extra at 68.73–68.87 seconds. Precision was 92.3% and recall 100% in those labeled windows. Event overlap allows one sample of tolerance. The 66 intervals across the full recording have no full-length reference. The development frames and event windows overlap, so their counts must stay separate. There is no labeled gaze-direction, emotion or pronunciation accuracy result.

The complete 240.227-second recording was processed locally and exported without the transcript. There were 54 segments, 622 recognized words and 11 pauses over 0.7 seconds. The transcript misheard the opening name. No paid service or independent fact search was used. The screen capture records the browser viewport silently during this run. Later UI checks reused the local result for both layouts.

Run the commands in [the measurement notes](accuracy-check.md) and the following regression checks from the repository root.

```powershell
.venv\Scripts\python.exe backend/validate_movements.py --video "podium-speech=C:\path\to\speech.mp4" --output .cache/events.json
.venv\Scripts\python.exe -m pytest -q -s backend/tests
node --experimental-strip-types --test frontend/tests/*.test.mjs
npm --prefix frontend run build
```
