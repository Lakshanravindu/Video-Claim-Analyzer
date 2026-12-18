"""Communication presets (sections 2.1 and 6): versioned rubrics, checklists and local prompts.

Weights are provisional practice aids. Each preset adapts the rubric to its audience and purpose,
for example a pitch needs a clear request and a debate needs an answer to the opposing argument.
Gaze, involuntary movement, gestures, accent, identity and inferred emotions are never scored.
"""
from fastapi import APIRouter

router = APIRouter()
RUBRIC_VERSION = "1.0"

DIMENSIONS = {
    "relevance": "Relevance and structure: answers the prompt in a logical order",
    "clarity": "Clarity: understandable explanation with concrete details",
    "conciseness": "Conciseness: avoids repetition and fits the time",
    "grammar": "Grammar and language: meaning-affecting issues only",
    "vocabulary": "Vocabulary: terms suited to the audience",
    "tone": "Tone: respectful and suited to the situation",
    "pace": "Pace: fast or slow sections that impede understanding",
    "fillers": "Filler management: disfluencies that interrupt meaning",
    "next_steps": "Recommendation and next steps: a clear decision or action for the audience",
    "engagement": "Audience connection: an opening, example or story that holds attention",
    "evidence": "Evidence and attribution: claims supported by data or named sources",
    "turn_taking": "Responsiveness: builds on what the other person said and invites a reply",
    "rebuttal": "Answer to the opposing argument: engages the strongest counterpoint",
    "request": "Clear request: states what is asked of the audience",
}

CHECKLISTS = {
    "behavioral": [("Situation", "Did I give the context?"), ("Task", "Did I explain my responsibility?"),
                   ("Action", "Did I describe what I did?"), ("Result", "Did I give a concrete outcome?")],
    "technical": [("Approach", "Did I state my approach?"), ("Reasoning", "Did I explain why?"),
                  ("Trade-offs", "Did I name an alternative and its cost?"),
                  ("Verification", "Did I say how I checked it worked?")],
    "general": [("Direct answer", "Did I answer the question in the first sentences?"),
                ("Example", "Did I give one concrete example?"),
                ("Link to the role", "Did I connect it to the role?")],
}

PRESETS = {
    "interview": dict(
        name="Job interview", audience="An interviewer assessing fit for a role",
        weights=dict(relevance=25, clarity=15, conciseness=15, grammar=10, vocabulary=10, tone=10, pace=10, fillers=5),
        checklist=None,  # depends on the interview type (behavioral, technical or general)
        prompts=dict(
            # Common company interview questions; answers are scored with the STAR checklist.
            behavioral=dict(en=["Tell me about a challenge relevant to {role}. What did you do and what changed?",
                                "Describe a disagreement with a teammate. How did you resolve it?",
                                "Tell me about a time you made a mistake. What did you learn?",
                                "Describe a time you had to meet a tight deadline.",
                                "Tell me about a time you showed leadership without being the manager.",
                                "Give an example of how you handled difficult feedback.",
                                "Tell me about a time you had to learn something new quickly.",
                                "Describe a situation where you had to persuade someone to see your point of view."],
                            si=["ඔබ අභියෝගයක් ජයගත් අවස්ථාවක් විස්තර කරන්න.", "ඔබ කණ්ඩායමක ගැටලුවක් විසඳුවේ කෙසේද?"]),
            technical=dict(en=["Walk me through a technical problem in {role}. How did you verify the solution?",
                               "Which trade-offs mattered in your last technical decision?",
                               "Describe a project you are proud of and your exact part in it.",
                               "How do you debug a problem you have never seen before?",
                               "Explain a complex technical idea from {role} to someone without that background.",
                               "How do you make sure your work is tested and reliable?",
                               "Tell me about a time a technical decision you made turned out to be wrong."],
                           si=["සංකීර්ණ ගැටලුවක් විසඳූ ආකාරය සහ විසඳුම පරීක්ෂා කළ ආකාරය විස්තර කරන්න.",
                               "විසඳුම් දෙකක් අතර තේරීමක් කළේ කෙසේද?"]),
            general=dict(en=["Tell me about yourself.", "Why are you interested in {role}?",
                             "Which skills would you bring to {role}?",
                             "What are your greatest strengths?",
                             "What is one weakness you are working on?",
                             "Why do you want to work for our company?",
                             "Where do you see yourself in five years?",
                             "Why should we hire you?",
                             "Why are you leaving your current role?",
                             "Do you have any questions for us?"],
                         si=["ඔබ ගැන කෙටියෙන් කියන්න.", "මෙම රැකියාව සඳහා ඔබ සුදුසු ඇයි?", "ඔබගේ ප්‍රධාන ශක්තිය කුමක්ද?"]))),
    "business": dict(
        name="Business presentation", audience="Colleagues or managers who need to make a decision",
        weights=dict(relevance=20, clarity=20, conciseness=15, next_steps=15, vocabulary=10, tone=5, pace=10, fillers=5),
        checklist=[("Purpose", "Did I say why this matters now?"), ("Key message", "Is there one main point?"),
                   ("Support", "Did I back it with a figure or example?"),
                   ("Next steps", "Did I end with a recommendation or decision?")],
        prompts=dict(en=["Give a 60-second project update to your manager and end with one recommendation.",
                         "Present a proposal to change one process in your team."],
                     si=["ඔබේ කළමනාකරුට ව්‍යාපෘතියක තත්ත්වය තත්පර 60කින් පවසා එක් නිර්දේශයක් කරන්න."])),
    "public_speaking": dict(
        name="Public speaking", audience="A general audience at an event",
        weights=dict(relevance=15, clarity=20, engagement=15, conciseness=10, vocabulary=10, tone=10, pace=15, fillers=5),
        checklist=[("Opening", "Did the opening set the topic?"), ("Central message", "Is there one message?"),
                   ("Story or example", "Did I use a story or example?"),
                   ("Closing", "Did I close by restating the message?")],
        prompts=dict(en=["Give a two-minute talk on a lesson you learned the hard way.",
                         "Introduce a speaker or a cause you care about."],
                     si=["ඔබ අමාරුවෙන් ඉගෙනගත් පාඩමක් ගැන මිනිත්තු දෙකක කතාවක් කරන්න."])),
    "academic": dict(
        name="Academic presentation", audience="Researchers, examiners or classmates",
        weights=dict(relevance=20, clarity=20, evidence=20, conciseness=10, vocabulary=10, grammar=5, pace=10, fillers=5),
        checklist=[("Question", "Did I state the research question?"), ("Method", "Did I explain the method?"),
                   ("Findings", "Did I give the main finding?"), ("Limitations", "Did I mention a limitation?"),
                   ("Sources", "Did I attribute evidence to sources?")],
        prompts=dict(en=["Summarize your project's research question, method and main finding in three minutes.",
                         "Explain one limitation of your study and how you would address it."],
                     si=["ඔබේ පර්යේෂණ ප්‍රශ්නය, ක්‍රමවේදය සහ ප්‍රධාන සොයාගැනීම විනාඩි තුනකින් පැහැදිලි කරන්න."])),
    "news": dict(
        name="News reporting", audience="Viewers or listeners who need accurate, neutral information",
        weights=dict(relevance=15, clarity=20, evidence=25, conciseness=15, tone=10, pace=10, fillers=5),
        checklist=[("Lead", "Did the first sentence give the main news?"), ("Who and what", "Did I say who and what?"),
                   ("When and where", "Did I say when and where?"), ("Attribution", "Did I name the source of each claim?"),
                   ("Neutral wording", "Did I avoid opinion?")],
        prompts=dict(en=["Report a local event in 45 seconds, naming your sources.",
                         "Read a short update on a weather warning with times and places."],
                     si=["ප්‍රදේශයේ සිදුවීමක් තත්පර 45කින් වාර්තා කර තොරතුරු ලබාගත් මූලාශ්‍ර නම් කරන්න."])),
    "conversation": dict(
        name="Casual conversation", audience="A friend, colleague or new acquaintance",
        weights=dict(relevance=20, clarity=15, turn_taking=20, tone=20, vocabulary=5, pace=15, fillers=5),
        checklist=[("Responds", "Did I respond to what was asked?"), ("Detail", "Did I share one relevant detail?"),
                   ("Question back", "Did I ask a question back?")],
        prompts=dict(en=["A new colleague asks what you did last weekend. Reply naturally.",
                         "Someone at an event asks what you do. Answer and keep the conversation going."],
                     si=["අලුත් සගයෙක් ඔබ සති අන්තයේ කළේ මොකක්දැයි අසයි. ස්වාභාවිකව පිළිතුරු දෙන්න."])),
    "debate": dict(
        name="Debate", audience="Judges and an opposing side",
        weights=dict(relevance=20, rebuttal=25, evidence=15, clarity=15, conciseness=10, tone=5, pace=5, fillers=5),
        checklist=[("Position", "Did I state my position?"), ("Reasons", "Did I give reasons?"),
                   ("Rebuttal", "Did I answer the opposing argument?"), ("Weighing", "Did I explain why my side wins?")],
        prompts=dict(en=["Argue for or against a four-day work week in two minutes. Answer one opposing point.",
                         "Rebut this claim: remote work always lowers productivity."],
                     si=["සතියට වැඩ දින හතරක් පක්ෂව හෝ විපක්ෂව මිනිත්තු දෙකක් තර්ක කර විරුද්ධ තර්කයකට පිළිතුරු දෙන්න."])),
    "pitch": dict(
        name="Product pitch", audience="Investors, customers or a selection panel",
        weights=dict(relevance=15, clarity=15, request=20, evidence=15, conciseness=15, tone=5, pace=10, fillers=5),
        checklist=[("Problem", "Did I state the problem?"), ("Solution", "Did I explain the solution?"),
                   ("Audience", "Did I say who it is for?"), ("Evidence", "Did I give evidence or traction?"),
                   ("Request", "Did I state a clear request?")],
        prompts=dict(en=["Pitch your product or idea in 90 seconds and end with a clear request.",
                         "Explain to a customer why they should try your service."],
                     si=["ඔබේ නිෂ්පාදනය හෝ අදහස තත්පර 90කින් ඉදිරිපත් කර පැහැදිලි ඉල්ලීමකින් අවසන් කරන්න."])),
}

for _id, _p in PRESETS.items():
    assert sum(_p["weights"].values()) == 100, _id
    assert set(_p["weights"]) <= set(DIMENSIONS), _id


def checklist(preset, kind="general"):
    p = PRESETS.get(preset) or PRESETS["interview"]
    return p["checklist"] or CHECKLISTS.get(kind, CHECKLISTS["general"])


def brief(profile):
    """What Astra receives about the preset: purpose, rubric dimensions and checklist. No weights."""
    preset = profile.get("preset") or "interview"
    p = PRESETS[preset]
    return dict(id=preset, name=p["name"], audience=p["audience"], rubric_version=RUBRIC_VERSION,
                dimensions={k: DIMENSIONS[k] for k in p["weights"]},
                checklist=[f"{label}: {hint}" for label, hint in checklist(preset, profile.get("kind", "general"))])


@router.get("/api/presets")
def catalog():
    return dict(rubric_version=RUBRIC_VERSION, dimensions=DIMENSIONS, checklists=CHECKLISTS,
                presets={k: {**v, "checklist": v["checklist"]} for k, v in PRESETS.items()})
