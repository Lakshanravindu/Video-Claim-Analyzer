import json
from types import SimpleNamespace

from backend.app import claims, coaching, facts


def test_local_drafts_with_previous_statement_and_sinhala_units():
    result = claims.review(claims.Passages(earlier="Annual export revenue reached Rs. 2 million.",
        passages=[dict(index=0, text="Annual export revenue reached Rs. 3 million in 2024."),
                  dict(index=1, text="Can we reach 8%?"),
                  dict(index=2, text="I think it will rise to 20%."),
                  dict(index=3, text="ආදායම රුපියල් මිලියන 10 දක්වා වැඩි වුණා."),
                  dict(index=4, text="Annual export revenue reached Rs. 3 million in 2024.")]))
    assert [d["occurrences"] for d in result["suggestions"]] == [[0, 4], [3]]
    assert "2024" in result["earlier"][0]["absent"]
    assert "verdict" not in result["suggestions"][0]
    assert claims.compare_passage("Revenue reached Rs. 2 million.", "Revenue reached LKR 20 lakh.")["matched"]
    assert not claims.compare_passage("Rates reached 2%.", "2022 marked a rise of 2 percentage points.")["matched"]
    assert claims.compare_passage("A public statement", "") is None


def test_cited_style_only_accepts_exact_speaker_quotes():
    turns = {0: dict(text="What changed?", role="question"),
             1: dict(text="We tested the new plan.", role="speaker")}
    item = dict(segment=1, quote="tested", rating=3, dimension="clarity", reason="Names the action.")
    raw = dict(ratings=[item, item, dict(item, segment=0, dimension="structure", quote="What"),
                        dict(item, dimension="vocabulary", quote="invented"),
                        dict(item, dimension="examples", reason=" ")])
    assert facts.grounded_style(facts.StyleReview(**raw).ratings, turns) == [item]
    combined = dict(**raw, claims=[], comparisons=[], answers=[])
    assert facts.parse_extraction(json.dumps(combined), turns, "")["ratings"] == [item]


def test_style_preview_contains_only_confirmed_turns_and_no_face_or_evidence():
    job = SimpleNamespace(result=dict(duration_sec=12, segments=[dict(start_sec=0, end_sec=12)],
                                      delivery={"face": {"gaze": "hidden"}}), ledger=coaching.Ledger())
    req = facts.RequestBody(limit_cents=30, context={}, turns=[
        dict(index=0, role="speaker", text="We tested the new plan.")])
    quote = facts.preview(job, "style", req)
    assert quote["allowed"]
    payload = json.loads(job.ledger.pending[3]["input"])
    assert set(payload) == {"context", "turns"}
    assert "face" not in str(payload) and "gaze" not in str(payload)
    assert job.ledger.pending[4] == "style"
