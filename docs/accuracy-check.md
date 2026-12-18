# SpeakLens real-video checks

Measurement version 1.0 · 18 December 2026 · [Results and model hash](../backend/validation/face_results.json)

**The count was correct at 43 of 50 additional timestamps (86%).** All seven errors were missed detections. The most difficult recording was the hallway, where the tracker returned no face at five of the nine times with people in view. Treat a missing signal as unknown. Do not use this percentage as a confidence score for a person or report.

## Foreground face counts

The reference categories are zero, one and two or more foreground faces. A side profile or downward-facing subject still counts. A background crowd in a cutaway is outside this definition. I visually labeled frames from contact sheets before scoring each set. The first set informed the settings. The second used different timestamps in the same recordings after the settings were fixed. The results share subjects and conditions, and adjacent observations are correlated. Independent reviewers and unseen recordings are still needed.

| Recording | Initial set, v0.9 | Initial set, v1.0 | Additional times, v1.0 | Additional errors in seconds |
|---|---:|---:|---:|---|
| Project speech with cutaways | 24/24 | 24/24 | 12/12 | None |
| Two people turning | 20/24 | 20/24 | 11/12 | 138 |
| One person turning | 21/22 | 21/22 | 10/11 | 126 |
| Walking in a hallway | 16/29 | 17/29 | 10/15 | 8, 14, 32, 56, 68 |
| **Total** | **81/99** | **82/99** | **43/50** | |

The hallway included motion blur, faces at several distances, glasses and facial hair. There are too few examples to isolate their effects. One partly visible subject at 43 seconds was marked ambiguous and excluded before the initial run. Sample times and labels are in [the initial set](../backend/validation/face_samples.json) and [the additional set](../backend/validation/face_audit.json). Each digit describes one sample from the start time at fixed intervals. A question mark skips that time.

| Additional set | Detected 0 | Detected 1 | Detected 2+ |
|---|---:|---:|---:|
| Expected 0 | 9 | 0 | 0 |
| Expected 1 | 4 | 21 | 0 |
| Expected 2+ | 3 | 0 | 13 |

A face was detected at 34/41 positive timestamps (82.9% recall) with 0 false detections among nine empty views. The tracker found exactly one face in 21/25 single-subject views. These checks evaluate the backend video analysis. The browser overlay processes a different frame stream.

## Movement and visibility checks

- The detection threshold changed from 0.50 to 0.35 with the face-presence threshold held at 0.50. The initial set had two groups miscounted as singles before the change and one afterward. One person was missed at 45 seconds in the two-person recording. The new one-second wait after a group prevented individual movement readings there. At the labeled times, usable single-face readings on non-single views fell from two to zero. A continuously missed second face can still escape this guard.
- The analyzer also withholds individual readings for face boxes under 1% of the frame or mean face brightness under 35 on a 0–255 scale. In a separate stress run, dividing RGB values by five in the solo clip still produced 21 detections at 22 checks, with zero usable movement readings. This synthetic darkening does not simulate every low-light camera.
- At four marked turns in the initial solo clip, absolute yaw ranged from 28.7° to 39°. The two marked tilts gave absolute roll of 40.6° and 46.1°. The tracker lost the face at 63 seconds when the head was down and during a side view at 126 seconds in the additional set. There was no calibrated angle reference.

For the movement check, I labeled the solo recording at one-second intervals from 45 through 54 seconds and 70 through 94 seconds. One ambiguous time per signal was excluded. A hit means the labeled time fell within an emitted interval using the normal clip median, thresholds and minimum duration of 0.15 seconds. The [labels](../backend/validation/face_actions.json) describe visible movements only.

| Signal | Positive times covered | Extra positives at 34 evaluated times | Missed positive times in seconds |
|---|---:|---:|---|
| Lip corners raised | 6/6 | 0 | None |
| Brows lowered | 3/6 | 0 | 86, 87, 90 |
| Eyelids closed | 0/3 | 0 | 51, 53, 80 |

Several positive samples belong to a single sustained movement. These are timestamp checks on one person. They cannot establish event-count accuracy. Keep blink counts disabled. The action run repeats the solo audit count and adds no new face-count samples.

## Speech and report checks

The project recording ran through local English transcription and delivery analysis. I reused that transcript when recomputing version 1.0 measurements. The 143.19-second recording produced 208 recognized words, 92.1 words/minute over the measured speech span, 15 pauses longer than 0.7 seconds and one change marker at 55–70 seconds. The timing-only estimate was 81/100 using 30% of the speaking rubric. These are outputs without reference ratings. At approximately 45–56 seconds, the recognized organization name and conference wording differed from the embedded English captions. Replay before quoting. Captions alone cannot establish word error rate.

The browser export test loaded the computed result through a temporary local test server and used the production report validator. It exercised PDF generation, JSON download with the transcript omitted, comparison import, removal and timestamp playback. There was no paid review or external claim verification. These checks do not validate Sinhala recognition, speaker identity, gaze, voice or posture accuracy, the professional speaking rubric, or the truth of a statement.

## Reproduction

Use FFmpeg, ffprobe, the project's Python environment and the face model from the [setup instructions](../README.md). Place the same project recording at `.cache/real-test.mp4`. The three other recordings are from [Intel IoT DevKit sample videos](https://github.com/intel-iot-devkit/sample-videos), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Place the original files in `.cache/validation/` with their names unchanged. Only the stress run changes brightness in memory. No recordings are included in this repository.

- `head-pose-face-detection-female-and-male.mp4`
- `head-pose-face-detection-male.mp4`
- `face-demographics-walking-and-pause.mp4`

Run from the project root. The validator checks SHA-256 before decoding and uses continuous tracking at 15 fps for the speech and 10 fps for the Intel recordings. It records numeric results without frames or names.

```powershell
.venv\Scripts\python.exe backend/validate_faces.py --dim --output .cache/validation/checked.json
.venv\Scripts\python.exe backend/validate_faces.py --labels backend/validation/face_audit.json --output .cache/validation/audit.json
.venv\Scripts\python.exe backend/validate_faces.py --labels backend/validation/face_actions.json --output .cache/validation/actions.json
```
