"""Summarize native-speaker review files into language accuracy results (Phase 6).

Reviewers open a recording in SpeakLens, use the Language check tab and download
"validation notes". Collect those JSON files in one folder and run:

    .venv\\Scripts\\python.exe backend/validate_language.py path\\to\\notes [--markdown results.md]

Results are grouped by language. Only files from a reviewer who is a native speaker of that
language count. Thresholds in backend/validation/thresholds.json are provisional: meeting them
does not enable anything. Update VALIDATION in backend/app/lang.py only after the team agrees
the thresholds and reviews the results.
"""
import argparse
import json
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from app.lang import WORD  # noqa: E402

KIND = "speaklens-language-validation"
THRESHOLDS = Path(__file__).resolve().parent / "validation" / "thresholds.json"


def distance(a, b):
    """Levenshtein edit distance between two sequences."""
    previous = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        current = [i]
        for j, y in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (x != y)))
        previous = current
    return previous[-1]


def clean(text):
    return unicodedata.normalize("NFC", text).casefold().replace("‍", "")


def tokens(text):
    return WORD.findall(clean(text))


def characters(text):
    # Sinhala spacing varies between writers, so character error ignores whitespace and punctuation.
    return [c for c in clean(text) if c.isalnum() or "඀" <= c <= "෿"]


def native(note):
    reviewer = note.get("reviewer") or {}
    need = "native_english" if note.get("language") == "en" else "native_sinhala"
    return bool(reviewer.get(need))


def load(paths):
    notes, skipped = [], []
    for path in paths:
        files = sorted(Path(path).glob("*.json")) if Path(path).is_dir() else [Path(path)]
        for file in files:
            try:
                note = json.loads(file.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                skipped.append((file.name, "not readable JSON"))
                continue
            if note.get("kind") != KIND or note.get("version") != 1:
                skipped.append((file.name, "not a version 1 validation note"))
            elif note.get("language") not in ("en", "si", "mixed"):
                skipped.append((file.name, "language must be en, si or mixed"))
            elif not native(note):
                skipped.append((file.name, "reviewer is not a native speaker of this language"))
            else:
                notes.append(note)
    return notes, skipped


def ratio(top, bottom):
    return round(top / bottom, 3) if bottom else None


def summarize(notes):
    groups = {}
    for note in notes:
        g = groups.setdefault(note["language"], dict(files=0, minutes=0.0, words=0, word_errors=0, chars=0,
                                                       char_errors=0, filler_yes=0, filler_no=0, missed=0,
                                                       numbers_ok=0, numbers=0, flags_hit=0, flags=0))
        g["files"] += 1
        g["minutes"] += float(note.get("duration_sec") or 0) / 60
        if note.get("transcript_checked"):
            for seg in note.get("segments") or []:
                ref, hyp = seg.get("reference") or "", seg.get("recognized") or ""
                g["words"] += len(tokens(ref))
                g["word_errors"] += distance(tokens(hyp), tokens(ref))
                g["chars"] += len(characters(ref))
                g["char_errors"] += distance(characters(hyp), characters(ref))
        for f in note.get("fillers") or []:
            g["filler_yes"] += f.get("label") == "filler"
            g["filler_no"] += f.get("label") == "not_filler"
        g["missed"] += len(note.get("missed_fillers") or [])
        for n in note.get("numbers") or []:
            if n.get("correct") is not None:
                g["numbers"] += 1
                g["numbers_ok"] += bool(n["correct"])
        for f in note.get("flags") or []:
            if f.get("verdict") in ("correct", "misheard"):
                g["flags"] += 1
                g["flags_hit"] += f["verdict"] == "misheard"
    out = {}
    for language, g in groups.items():
        out[language] = dict(
            files=g["files"], minutes=round(g["minutes"], 1),
            reference_words=g["words"],
            word_error_rate=ratio(g["word_errors"], g["words"]),
            character_error_rate=ratio(g["char_errors"], g["chars"]),
            filler_precision=ratio(g["filler_yes"], g["filler_yes"] + g["filler_no"]),
            filler_recall=ratio(g["filler_yes"], g["filler_yes"] + g["missed"]),
            labeled_fillers=g["filler_yes"] + g["filler_no"],
            number_accuracy=ratio(g["numbers_ok"], g["numbers"]), labeled_numbers=g["numbers"],
            flag_precision=ratio(g["flags_hit"], g["flags"]), labeled_flags=g["flags"])
    return out


def judge(results, thresholds):
    """Compare each result with its provisional threshold. None means not enough reviewed data."""
    verdicts = {}
    for language, r in results.items():
        t = thresholds.get(language) or thresholds.get("default") or {}
        enough = r["minutes"] >= t.get("min_minutes", 0) and r["files"] >= t.get("min_files", 0)
        checks = {}
        for metric, (limit, better) in {
            "word_error_rate": (t.get("max_word_error_rate"), "lower"),
            "character_error_rate": (t.get("max_character_error_rate"), "lower"),
            "filler_precision": (t.get("min_filler_precision"), "higher"),
            "filler_recall": (t.get("min_filler_recall"), "higher"),
            "number_accuracy": (t.get("min_number_accuracy"), "higher"),
        }.items():
            value = r[metric]
            if limit is None or value is None or not enough:
                checks[metric] = None
            else:
                checks[metric] = value <= limit if better == "lower" else value >= limit
        verdicts[language] = dict(enough_data=enough, checks=checks)
    return verdicts


def markdown(results, verdicts, skipped):
    names = {"si": "Sinhala", "mixed": "Mixed Sinhala-English", "en": "English"}
    lines = ["# Language validation results", "",
             "Provisional thresholds only. Meeting them does not enable a measurement.", ""]
    for language, r in sorted(results.items()):
        v = verdicts[language]
        lines += [f"## {names[language]}", "",
                  f"{r['files']} reviewed recordings, {r['minutes']} minutes."
                  + ("" if v["enough_data"] else " **Not enough reviewed data for a verdict.**"), "",
                  "| Measure | Result | Meets provisional threshold |", "|---|---|---|"]
        for metric in ("word_error_rate", "character_error_rate", "filler_precision", "filler_recall",
                       "number_accuracy", "flag_precision"):
            value = r[metric]
            check = v["checks"].get(metric)
            lines.append(f"| {metric.replace('_', ' ').capitalize()} | {'—' if value is None else value} | "
                         f"{'—' if check is None else 'Yes' if check else 'No'} |")
        lines.append("")
    if skipped:
        lines += ["## Skipped files", ""] + [f"- {name}: {why}" for name, why in skipped] + [""]
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("paths", nargs="+", help="Validation note files or folders")
    parser.add_argument("--markdown", help="Write a Markdown summary to this file")
    args = parser.parse_args(argv)
    notes, skipped = load(args.paths)
    results = summarize(notes)
    verdicts = judge(results, json.loads(THRESHOLDS.read_text(encoding="utf-8")))
    text = markdown(results, verdicts, skipped)
    if args.markdown:
        Path(args.markdown).write_text(text, encoding="utf-8")
    print(text)
    return 0 if notes else 1


if __name__ == "__main__":
    sys.exit(main())
