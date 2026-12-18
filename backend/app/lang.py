"""Sinhala and mixed Sinhala-English support: scripts, numerals, syllables and review flags.

Everything here is a local heuristic. None of it has been validated with native speakers yet,
so callers label the results as unvalidated (see VALIDATION) and offer them for review.
"""
import re
from decimal import Decimal
from functools import lru_cache

SINHALA = re.compile(r"[඀-෿]")
LATIN = re.compile(r"[A-Za-z]")
TAMIL = re.compile(r"[஀-௿]")
WORD = re.compile(r"[඀-෿‍]+|[A-Za-z][A-Za-z'’]*|[0-9]+(?:[.,][0-9]+)*")
LITH = str.maketrans("෦෧෨෩෪෫෬෭෮෯", "0123456789")

# Which measurements a native-speaker benchmark has confirmed. Change a value only after
# backend/validate_language.py meets the agreed thresholds on reviewed recordings.
VALIDATION = {
    "si": {"transcription": False, "fillers": False, "pace": False, "numerals": False, "flags": False},
    "mixed": {"transcription": False, "fillers": False, "pace": False, "numerals": False, "flags": False},
    "en": {"transcription": False, "fillers": False, "pace": False, "numerals": True, "flags": False},
}
LANGUAGES = ("auto", "en", "si", "mixed")


def script(text):
    """The writing system of a passage: si, en, ta, mixed or empty when there are no letters."""
    si, en, ta = len(SINHALA.findall(text)), len(LATIN.findall(text)), len(TAMIL.findall(text))
    total = si + en + ta
    if not total:
        return ""
    if ta / total >= 0.5:
        return "ta"
    if si and en and min(si, en) / total >= 0.15:
        return "mixed"
    return "si" if si >= en else "en"


def word_script(text):
    return "si" if SINHALA.search(text) else "en" if LATIN.search(text) else ""


def mix(segments):
    """How much of the transcript is in each script and how often the speaker switches."""
    counts, switches, last = {"si": 0, "en": 0}, 0, ""
    for seg in segments:
        for w in seg.get("words") or [dict(text=t) for t in WORD.findall(seg.get("text", ""))]:
            kind = word_script(w["text"])
            if kind not in counts:
                continue
            counts[kind] += 1
            switches += bool(last and kind != last)
            last = kind
    total = sum(counts.values())
    return dict(words=total, sinhala_share=round(counts["si"] / total, 3) if total else None,
                english_share=round(counts["en"] / total, 3) if total else None, switches=switches)


# ---- Syllables ----
VOWELS = re.compile(r"[අ-ඖ]")
CONSONANT = re.compile(r"[ක-ෆ](?![්])")


def syllables(text):
    """Approximate Sinhala syllables: independent vowels plus consonants not killed by al-lakuna (්)."""
    return len(VOWELS.findall(text)) + len(CONSONANT.findall(text))


# ---- Sinhala number words ----
UNITS = {1: ["එක"], 2: ["දෙක"], 3: ["තුන"], 4: ["හතර"], 5: ["පහ"], 6: ["හය"], 7: ["හත"], 8: ["අට"],
         9: ["නවය", "නමය"]}
UNITS_JOIN = {1: ["එක්"], 2: ["දෙ"], 3: ["තුන්"], 4: ["හාර", "හතර"], 5: ["පන්"], 6: ["හය"], 7: ["හත්"],
              8: ["අට"], 9: ["නව"]}
TEENS = {10: ["දහය", "දහයයි"], 11: ["එකොළහ"], 12: ["දොළහ"], 13: ["දහතුන"], 14: ["දාහතර", "දහහතර"],
         15: ["පහළොව"], 16: ["දාසය", "දහසය"], 17: ["දාහත", "දහහත"], 18: ["දහඅට"], 19: ["දහනවය", "දහනමය"]}
TEENS_JOIN = {10: ["දස", "දහ"], 11: ["එකොළොස්"], 12: ["දොළොස්"], 13: ["දහතුන්"], 14: ["දාහතර"],
              15: ["පහළොස්"], 16: ["දාසය"], 17: ["දාහත්"], 18: ["දහඅට"], 19: ["දහනව"]}
TENS = {20: "විස්ස", 30: "තිහ", 40: "හතළිහ", 50: "පනහ", 60: "හැට", 70: "හැත්තෑව", 80: "අසූව", 90: "අනූව"}
TENS_JOIN = {20: "විසි", 30: "තිස්", 40: "හතළිස්", 50: "පනස්", 60: "හැට", 70: "හැත්තෑ", 80: "අසූ", 90: "අනූ"}
THOUSAND = ["දහස්", "දහස", "දාහ"]
HUNDRED = ["සිය", "සියය"]
SUFFIXES = ["කින්", "කට", "කුත්", "ක්", "ක", "යි", "ද"]
# Common words that are also numbers. They are converted only next to a scale, currency or percent.
AMBIGUOUS = {"එක", "දහස්"}
# "සියයට" (per hundred) marks a percentage, so it is never read as the number 100.
NOT_NUMBERS = {"සියයට", "සියයකට"}


@lru_cache(maxsize=1)
def lexicon():
    standalone, joined = {}, {}
    for n, forms in {**UNITS, **TEENS}.items():
        for f in forms:
            standalone[f] = n
    for n, forms in {**UNITS_JOIN, **TEENS_JOIN}.items():
        for f in forms:
            joined.setdefault(f, n)
    for t, form in TENS.items():
        standalone[form] = t
    for t, form in TENS_JOIN.items():
        joined.setdefault(form, t)
        for u, forms in UNITS.items():
            for f in forms:
                standalone[form + f] = t + u
        for u, forms in UNITS_JOIN.items():
            for f in forms:
                joined.setdefault(form + f, t + u)
    below_100 = dict(standalone)
    hundreds = {"සියය": 100, "එකසිය": 100}
    for h, forms in UNITS_JOIN.items():
        for f in forms:
            if h > 1:
                hundreds[f + "සිය"] = h * 100
    for prefix, value in hundreds.items():
        standalone.setdefault(prefix, value)
        for rest, n in below_100.items():
            standalone.setdefault(prefix + rest, value + n)
    thousands = {k: 1000 for k in THOUSAND}
    for prefix, m in list(joined.items()) + [(k, v) for k, v in hundreds.items() if k != "සියය"]:
        for k in THOUSAND:
            thousands.setdefault(prefix + k, m * 1000)
    joined_only = {k: v for k, v in joined.items() if k not in standalone}
    return standalone, thousands, set(hundreds) - {"සියය"}, joined_only


def stem_value(stem):
    """(value, expects_more) for a whole stem, splitting off a thousands prefix if needed."""
    standalone, thousands, open_hundreds, joined_only = lexicon()
    if stem in standalone:
        return standalone[stem], stem in open_hundreds
    if stem in joined_only:
        # විසි, පනස්, දෙ ... count only when a unit or දහස follows (checked by numbers()).
        return joined_only[stem], "joined"
    for cut in range(len(stem), 0, -1):
        if stem[:cut] in thousands:
            rest = stem[cut:]
            if not rest:
                return thousands[stem], True
            if rest in standalone:
                return thousands[stem[:cut]] + standalone[rest], rest in open_hundreds
    return None


def number_word(token):
    """Value of one Sinhala number word such as විසිපහක් (25) or දෙදහස් (2000), else None."""
    token = token.replace("‍", "")
    if token in NOT_NUMBERS:
        return None
    for suffix in [""] + SUFFIXES:
        if suffix and not token.endswith(suffix):
            continue
        stem = token[: len(token) - len(suffix)] if suffix else token
        if stem and (parsed := stem_value(stem)):
            return parsed
    return None


def numbers(text):
    """Sinhala number words and Sinhala digits with their character spans and values.

    Consecutive words combine when the first ends at a larger place, as in දෙදහස් විසිහතර (2024).
    "දශම" (point) joins a decimal, as in හතර දශම පහ (4.5).
    """
    found = []
    tokens = list(WORD.finditer(text))
    i = 0
    while i < len(tokens):
        m = tokens[i]
        parsed = number_word(m.group())
        if not parsed:
            i += 1
            continue
        value, state = parsed
        start, end, j = m.start(), m.end(), i + 1
        while j < len(tokens) and SINHALA.search(tokens[j].group()) and not text[end:tokens[j].start()].strip():
            nxt = number_word(tokens[j].group())
            if not nxt:
                break
            place = 1000 if value % 1000 == 0 else 100 if value % 100 == 0 else 10 if value % 10 == 0 else 0
            if j == i + 1 and m.group() in ("දහස්", "දාහ") and nxt[0] < 1000:
                value, state = nxt[0] * 1000, nxt[1]        # රුපියල් දහස් පහක් = 5,000 (scale first)
            elif state == "joined" and nxt[0] == 1000:
                value, state = value * 1000, True          # පනස් දහසක් = 50,000
            elif state == "joined" and nxt[0] < 10:
                value, state = value + nxt[0], nxt[1]       # පනස් පහ = 55
            elif state is True and nxt[0] < (place or 1):
                value, state = value + nxt[0], nxt[1]       # දෙදහස් විසිහතර = 2024
            elif state != "joined" and nxt[0] == 1000 and value < 1000:
                value, state = value * 1000, True           # දෙක දහසක්
            else:
                break
            end, j = tokens[j].end(), j + 1
        if state == "joined" and j == i + 1:
            i += 1                                          # a lone joined form such as නව (new)
            continue
        decimal = None
        if (j + 1 < len(tokens) and tokens[j].group() == "දශම"):
            digits = []
            k = j + 1
            while k < len(tokens) and (d := number_word(tokens[k].group())) and d[0] < 10:
                digits.append(str(d[0]))
                k += 1
            if digits:
                decimal = "".join(digits)
                end, j = tokens[k - 1].end(), k
        number = Decimal(f"{value}.{decimal}") if decimal else Decimal(value)
        found.append(dict(start=start, end=end, text=text[start:end], value=number,
                          ambiguous=j == i + 1 and not decimal and any(
                              m.group().replace("\u200d", "").startswith(w) and len(m.group()) <= len(w) + 4
                              for w in AMBIGUOUS)))
        i = j
    for m in re.finditer(r"[෦-෯]+(?:[.,][෦-෯]+)*", text):
        found.append(dict(start=m.start(), end=m.end(), text=m.group(),
                          value=Decimal(m.group().translate(LITH).replace(",", "")), ambiguous=False))
    return sorted(found, key=lambda f: f["start"])


NUMERIC_CONTEXT = re.compile(r"(සියයට|රු\.?|රුපියල්|ලක්ෂ|මිලියන|කෝටි|බිලියන|දහස|%|rs\.?|lkr|million|billion|"
                             r"crore|lakh|percent)", re.IGNORECASE)


def normalize(text):
    """Text with Sinhala number words written as digits, plus a map back to original offsets.

    Returns (normalized, mapping) where mapping[i] is the original offset of normalized index i
    and mapping[len(normalized)] is len(text). Ambiguous words such as එක stay unchanged unless
    a scale, currency or percent marker is next to them.
    """
    out, mapping, pos = [], [], 0
    for item in numbers(text):
        if item["ambiguous"]:
            near = text[max(0, item["start"] - 12):item["start"]] + " " + text[item["end"]:item["end"] + 12]
            if not NUMERIC_CONTEXT.search(near):
                continue
        out.append(text[pos:item["start"]])
        mapping.extend(range(pos, item["start"]))
        digits = format(item["value"], "f")
        out.append(digits)
        mapping.extend([item["start"]] * len(digits))
        pos = item["end"]
    out.append(text[pos:])
    mapping.extend(range(pos, len(text)))
    mapping.append(len(text))
    return "".join(out), mapping


# ---- Words to check after recognition ----
MONTHS = ("ජනවාරි|පෙබරවාරි|මාර්තු|අප්‍රේල්|අප්රේල්|මැයි|ජූනි|ජූලි|අගෝස්තු|සැප්තැම්බර්|ඔක්තෝබර්|"
          "නොවැම්බර්|දෙසැම්බර්|january|february|march|april|may|june|july|august|september|october|"
          "november|december")
DATE = re.compile(rf"^(?:{MONTHS})|^(?:19|20)\d\d$|^(?:අවුරුද්|වර්ෂ|year|today|yesterday|ඊයේ|අද|හෙට)", re.I)
NEGATION = re.compile(r"^(?:not|no|never|none|nothing|nobody|cannot|.*n't|නැහැ|නෑ|නැත|නැති|නොවේ|නෙවෙයි|"
                      r"නෙමෙයි|එපා|බැහැ|බෑ|නො.+)$", re.I)
NUMERAL = re.compile(r"\d|[෦-෯]")
LOW_CONFIDENCE = 0.6


def word_times(seg, start, end):
    """Timestamps of the words covering characters start..end of a segment's text, else the segment's."""
    text, pos, hits = seg.get("text", ""), 0, []
    for w in seg.get("words") or []:
        piece = w["text"].strip()
        at = text.find(piece, pos) if piece else -1
        if at < 0:
            continue
        pos = at + len(piece)
        if at < end and pos > start:
            hits.append(w)
    if not hits:
        return seg["start_sec"], seg["end_sec"]
    return hits[0]["start_sec"], hits[-1]["end_sec"]


def flags(segments):
    """Recognized words whose meaning matters most if misheard: numerals, dates, negation, names.

    A word is flagged when the recognizer was unsure of it. Every Sinhala number word is also
    listed once, with its parsed value, so a reviewer can confirm the conversion.
    """
    out = []
    for n, seg in enumerate(segments):
        words = seg.get("words") or []
        for k, w in enumerate(words):
            text = w["text"].strip()
            bare = re.sub(r"[^\w඀-෿‍'’%.,]", "", text).strip(".,")
            if not bare:
                continue
            p = w.get("probability")
            kind = ("numeral" if NUMERAL.search(bare) or number_word(bare) else
                    "date" if DATE.search(bare) else
                    "negation" if NEGATION.match(bare) else
                    "name" if k and bare[:1].isupper() and bare[1:].islower() and len(bare) > 2 else "")
            if kind and p is not None and p < LOW_CONFIDENCE:
                out.append(dict(segment=n, start_sec=w["start_sec"], end_sec=w["end_sec"], text=text,
                                kind=kind, probability=round(float(p), 2),
                                reason="The recognizer was unsure of this word. Replay before relying on it."))
        for item in numbers(seg.get("text", "")):
            start, end = word_times(seg, item["start"], item["end"])
            out.append(dict(segment=n, start_sec=start, end_sec=end, text=item["text"],
                            kind="number_word", probability=None, value=format(item["value"], "f"),
                            ambiguous=item["ambiguous"],
                            reason=("Also an ordinary word. Converted only beside a scale, currency or percent."
                                    if item["ambiguous"] else "Sinhala number read as " + format(item["value"], "f") + ".")))
    return out[:300]


# ---- Search wording ----
INDIAN = [(Decimal(10**7), "crore", "කෝටි"), (Decimal(10**5), "lakh", "ලක්ෂ")]


def variants(query):
    """Alternate spellings of a search query, made locally.

    1. Number words written as digits (ලක්ෂ විසිපහ -> ලක්ෂ 25).
    2. Amounts in English scale words (ලක්ෂ 25 -> 2.5 million, මිලියන 100 -> 100 million, සියයට 40 -> 40%),
       for English-language sources. Other words stay as they are for the user to translate.
    """
    from .claims import figures
    out, seen = [], {" ".join(query.split())}

    def add(text, note):
        text = " ".join(text.split())
        if text and text not in seen:
            seen.add(text)
            out.append(dict(query=text, note=note))

    digits, _ = normalize(query.translate(LITH))
    add(digits, "Numbers written as digits")
    english = digits
    for f in reversed(figures(digits)):
        if f.percent:
            words = f"{f.number:f}%"
        elif f.scale:
            value = f.value
            words = (f"{value / 10**12:g} trillion" if value >= 10**12 else f"{value / 10**9:g} billion" if value >= 10**9
                     else f"{value / 10**6:g} million" if value >= 10**6 else f"{value:,.0f}")
        else:
            continue
        currency = {"rs": "Rs. ", "$": "US$ "}.get(f.currency, f.currency.upper() + " " if f.currency else "")
        english = english[:f.start] + currency + words + english[f.end:]
    add(english, "Amounts in English number words, for English-language sources")
    return out
