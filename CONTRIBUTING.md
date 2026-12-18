# Contributing to SpeakLens AI

Bug fixes, tests, accessibility improvements, and Sinhala and English examples are welcome.

## Before you start

- Check the existing issues. For larger changes, open an issue that describes the user problem and the behavior you propose. Wait for agreement before you write the code.
- Keep each pull request to one change. Small pull requests are reviewed faster.

## Set up

Install Python 3.11, Node 24 and FFmpeg, and make sure `ffmpeg` and `ffprobe` are on PATH. Then run these commands from the repository root:

```sh
python -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-vision.txt   # Windows: .venv\Scripts\python.exe
npm --prefix frontend ci
```

To run the full app with local speech recognition, follow [Run locally](README.md#run-locally).

## Run the checks

CI runs these checks on every pull request. A pull request can be merged only after they pass.

```sh
python -m pytest -q backend/tests          # from the repository root
cd frontend && npm run build && node --test tests/*.test.mjs
```

Tests must run without API keys. Mock OpenAI, Tavily and any other outside service.

## Rules

1. Use fictional examples and synthetic data. Do not commit real recordings, transcripts, faces, personal details or credentials.
2. Keep evidence checks independent of appearance and delivery metrics. Facial expression output describes visible movement only. It must never claim emotion, honesty or deception.
3. If a change sends new data to an outside service or raises model or search costs, explain it in the pull request.
4. Document new dependencies and check their licenses before you add them. Do not commit model weights or media files.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change and add tests for it.
3. Open a pull request and fill in the template.
4. A maintainer reviews it after CI passes. First-time contributors wait for a maintainer to approve the CI run.

Contributions are accepted under the [MIT license](LICENSE). Submit only work that you have permission to share.
