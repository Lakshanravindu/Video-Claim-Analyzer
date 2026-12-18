"""Speaker's own words (section 7.5). Finds possible first-person statements about feelings or
pressure for the reviewer to confirm. It describes grammar only: who is speaking, negation,
hypothetical wording and time reference. It never labels anyone's current internal state."""
import re

from .claims import SENTENCE

FEELING = re.compile(
    r"(?<![a-z])(afraid|scared|frighten\w*|fear\w*|worr\w*|anxious|anxiety|nervous|pressur\w*|threaten\w*|"
    r"intimidat\w*|stress\w*|upset|angry|anger|ashamed|uncomfortable|unsafe|terrified|panic\w*|helpless)(?![a-z])"
    r"|බය|භය|බිය|කනස්සල්ල|පීඩන|තර්ජන|ආතතිය|කලබල|ලැජ්ජ|තරහ|අසරණ", re.I)
FIRST = re.compile(r"(?<![a-z'])(i|i'm|i've|i'd|i'll|me|my|myself|we|we're|we've|us|our)(?![a-z])|මම|මට|මගේ|අපි|අපට|අපිට|අපේ", re.I)
NEGATED = re.compile(r"(?<![a-z])(not|never|no longer|nothing|none|without)(?![a-z])|n't|නැහැ|නෑ|නැත|නොවේ|නැති|නො", re.I)
HYPOTHETICAL = re.compile(r"(?<![a-z])(if|would|could|might|imagine|suppose|unless)(?![a-z])|නම්|හිතන්න|වෙන්න පුළුවන්", re.I)
ATTRIBUTED = re.compile(r"(?<![a-z])(they say|they said|people say|said that|says that|claim\w*|accus\w*|"
                        r"reported|according to)(?![a-z])|[\"“”]|කියනවා|කිව්වා|කියයි|චෝදනා", re.I)
PAST = re.compile(r"(?<![a-z])(was|were|felt|had|used to|last (?:year|month|week|time)|ago|back then|"
                  r"at that time|then|yesterday|earlier)(?![a-z])|ගිය අවුරුද්දේ|ගිය සතියේ|එදා|කලින්|ඒ කාලේ|"
                  r"වුණා|උණා|තිබුණා|දැනුණා|හිටියා", re.I)
NOTE = "A self-report records the speaker's own account. It does not establish their present internal state."


def candidates(passages):
    found = []
    for index, text in passages:
        for sentence in SENTENCE.split(text):
            cue = FEELING.search(sentence)
            if not cue or not FIRST.search(sentence):
                continue
            flags = dict(negated=bool(NEGATED.search(sentence)), hypothetical=bool(HYPOTHETICAL.search(sentence)),
                         attributed=bool(ATTRIBUTED.search(sentence)), past_reference=bool(PAST.search(sentence)))
            reasons = []
            if flags["attributed"]:
                reasons.append("Words may be attributed to someone else. Check who is speaking.")
            if flags["negated"]:
                reasons.append("Contains negation. Check what is denied.")
            if flags["hypothetical"]:
                reasons.append("Hypothetical or conditional wording.")
            if flags["past_reference"]:
                reasons.append("Refers to a past time, not the moment of recording.")
            found.append(dict(index=index, original=sentence.strip()[:600], cue=cue[0], flags=flags,
                              checks=reasons, note=NOTE))
    return found[:40]
