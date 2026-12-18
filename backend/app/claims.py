"""Local arithmetic checks for spoken figures. No network access and no verdicts.

A statement such as "from 100 million to 80 million, a 40% reduction" contains its own
arithmetic: the stated figures imply a 20% reduction. That discrepancy can be shown even when
the underlying amounts remain unverified. Only the stated numbers are compared with each other.
"""
import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from pydantic import BaseModel, Field

from . import lang

# English and Sinhala scale words, including South Asian lakh and crore.
SCALES = {
    "thousand": 10**3, "k": 10**3, "lakh": 10**5, "lakhs": 10**5, "lac": 10**5,
    "million": 10**6, "mn": 10**6, "crore": 10**7, "crores": 10**7,
    "billion": 10**9, "bn": 10**9, "trillion": 10**12,
    "දහස": 10**3, "ලක්ෂ": 10**5, "මිලියන": 10**6, "කෝටි": 10**7, "බිලියන": 10**9, "ට්‍රිලියන": 10**12,
}
ENGLISH = "|".join(sorted((k for k in SCALES if k.isascii()), key=len, reverse=True))
SINHALA = "|".join(k for k in SCALES if not k.isascii())
NUMBER = r"\d+(?:,\d{2,3})*(?:\.\d+)?"
PERCENT = r"%|\s?per\s?cent(?![a-z])|\s?percent(?![a-z])"
POINTS = r"\s?(?:percentage\s+points?|points?|ප්‍රතිශත\s*ඒකක)"
CURRENCY = r"(?:rs\.?|lkr|usd|us\$|\$|€|£|රු\.?|රුපියල්)\s?"
FIGURE = re.compile(
    rf"(?P<cur>{CURRENCY})?(?P<pct_pre>සියයට\s?)?(?P<pre>{SINHALA})?\s?(?P<num>{NUMBER})"
    rf"(?P<unit>{POINTS}|{PERCENT}|\s?(?:{ENGLISH})(?![a-z])|\s?(?:{SINHALA}))?",
    re.IGNORECASE)
APPROX = re.compile(r"(about|around|nearly|almost|roughly|approximately|approx\.?|over|more than|"
                    r"less than|under|close to|some|පමණ|පමණක්|ආසන්න|වඩා|ඉක්මවා)", re.IGNORECASE)
FALL = re.compile(r"(?<![a-z])(reduc|decreas|declin|cut|drop|fell|fall|lower|down|shrank|shrunk|slash)"
                  r"|අඩු|පහළ|කපා", re.IGNORECASE)
RISE = re.compile(r"(?<![a-z])(increas|rose|rise|rising|grow|grew|higher|up(?![a-z])|jump|boost|rais)"
                  r"|වැඩි|ඉහළ", re.IGNORECASE)
MULTIPLES = [(re.compile(r"\bhalved\b|අඩකින්|අඩක්\s*දක්වා", re.I), Decimal(-50), "halving"),
             (re.compile(r"\bdoubled\b|දෙගුණ", re.I), Decimal(100), "doubling"),
             (re.compile(r"\btripled\b|තෙගුණ", re.I), Decimal(200), "tripling")]
# Abbreviations such as "Rs. 5" are followed by a digit or lowercase word, not a new sentence.
SENTENCE = re.compile(r"(?<=[.!?।])\s+(?![\da-z])|\n+")


class Passage(BaseModel):
    index: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=3000)


class Passages(BaseModel):
    earlier: str = Field(default="", max_length=900)
    passages: list[Passage] = Field(min_length=1, max_length=120)


@dataclass
class Figure:
    start: int
    end: int
    raw: str
    number: Decimal
    scale: int | None
    percent: bool
    points: bool
    currency: str

    @property
    def value(self):
        return self.number * (self.scale or 1)


def figures(text):
    """Figures with offsets into the original text. Sinhala number words and digits are read too."""
    found = []
    norm, mapping = lang.normalize(text.translate(lang.LITH))
    for m in FIGURE.finditer(norm):
        try:
            number = Decimal(m["num"].replace(",", ""))
        except InvalidOperation:
            continue
        unit = (m["unit"] or "").strip().casefold()
        # Ordinals such as 10th or 2nd name a position, not an amount.
        if not unit and not m["cur"] and re.match(r"(?:st|nd|rd|th)(?![a-z])", norm[m.end("num"):], re.IGNORECASE):
            continue
        pre = m["pre"] or ""
        points = bool(unit) and bool(re.fullmatch(POINTS, " " + unit, re.IGNORECASE)) and "%" not in unit
        percent = bool(m["pct_pre"]) or "%" in unit or "cent" in unit
        scale = None
        for word in (pre, unit):
            for key, size in SCALES.items():
                if word and (word == key or (not key.isascii() and word.startswith(key))):
                    scale = size
        currency = re.sub(r"[\s.]", "", (m["cur"] or "").casefold())
        start, end = mapping[m.start()], mapping[m.end()]
        found.append(Figure(start, end, text[start:end].strip(), number, scale, percent, points,
                            {"රු": "rs", "රුපියල්": "rs", "lkr": "rs", "us$": "$", "usd": "$"}.get(currency, currency)))
    return found


def fmt(value):
    value = Decimal(value)
    text = f"{value:,.2f}".rstrip("0").rstrip(".")
    return "0" if text in {"-0", ""} else text


def tolerance(stated, approximate):
    exponent = stated.number.normalize().as_tuple().exponent
    places = max(0, -exponent) if isinstance(exponent, int) else 0
    base = Decimal("0.5") * Decimal(10) ** -places
    return max(Decimal(2), abs(stated.number) / 10) if approximate else max(base, Decimal("0.05"))


def ranges(sentence, items):
    """Pairs written as 'from A to B' or the Sinhala 'A සිට B දක්වා'."""
    for a, b in zip(items, items[1:]):
        between = sentence[a.end:b.start]
        before = sentence[max(0, a.start-12):a.start]
        english = re.search(r"from\s*$", before, re.I) and re.fullmatch(r"\s*(?:down\s+|up\s+)?to\s*", between, re.I)
        sinhala = re.fullmatch(r"\s*(?:ක්|ක)?\s*සිට\s*", between) and re.match(
            r"\s*(?:ක්|ක|ට|කට)?\s*(?:දක්වා|ට|කට|වෙත)", sentence[b.end:b.end+12]) is not None
        if english or sinhala:
            yield a, b


def direction(text):
    fall, rise = FALL.search(text), RISE.search(text)
    if fall and not rise:
        return -1
    if rise and not fall:
        return 1
    return 0


def compare(a, b, stated, approximate, sign, tail="", label=None):
    """Compare a stated change with the change implied by the stated endpoints."""
    if a.currency and b.currency and a.currency != b.currency:
        return "inconclusive", "", "The two figures use different currencies."
    if a.percent != b.percent:
        return "inconclusive", "", "One figure is a percentage and the other is an amount."
    if (a.scale or b.scale) and a.scale != b.scale:
        # "from 100 to 80 million" applies the shared scale to both endpoints.
        if not a.scale or not b.scale:
            a.scale = b.scale = a.scale or b.scale
    before, after = a.value, b.value
    if before <= 0:
        return "inconclusive", "", "A relative change needs a positive starting value."
    points = after - before
    relative = points / before * 100
    unit = " percentage points" if a.percent else ""
    formula = (f"{fmt(after)} − {fmt(before)} = {fmt(points)}{unit}. "
               f"({fmt(after)} − {fmt(before)}) / {fmt(before)} × 100 = {fmt(relative)}% relative change.")
    if stated is None:
        return "computed", formula, "No stated change to compare. The endpoints alone cannot be checked here."
    claimed = stated.number if sign == 0 else stated.number.copy_abs() * sign
    if sign and points and (points > 0) != (sign > 0):
        word = "an increase" if points > 0 else "a reduction"
        return "conflict", formula, f"The stated endpoints show {word}, but the statement describes the opposite direction."
    allowed = tolerance(stated, approximate)
    near = (lambda x: abs(abs(x) - abs(claimed)) <= allowed) if sign == 0 else (lambda x: abs(x - claimed) <= allowed)
    said = label or f"{fmt(stated.number)}{' percentage points' if stated.points else '%'}"
    if stated.points:
        if not a.percent:
            return "inconclusive", formula, "Percentage points apply to rates, not amounts."
        if near(points):
            return "consistent", formula, f"The stated {said} matches the endpoints."
        return "conflict", formula, f"The endpoints imply {fmt(abs(points))} percentage points, not {said}."
    if near(relative):
        qualifier = " within the speaker's approximate wording" if approximate else ""
        return "consistent", formula, f"The stated {said} matches the endpoints{qualifier}."
    if a.percent and near(points):
        return ("inconclusive", formula,
                f"The stated {said} matches the change in percentage points, not the {fmt(abs(relative))}% "
                "relative change. Clarify which measure was meant.")
    implied = f"{fmt(abs(relative))}%" + (f" relative ({fmt(abs(points))} percentage points)" if a.percent else "")
    return "conflict", formula, f"The stated endpoints imply {implied}, not {said}.{tail}"


def units(passages):
    for index, text in passages:
        for sentence in SENTENCE.split(text):
            if sentence.strip():
                items = figures(sentence)
                pairs = list(ranges(sentence, items))
                used = {id(x) for pair in pairs for x in pair}
                yield dict(index=index, text=sentence, pairs=pairs,
                           stated=[f for f in items if (f.percent or f.points) and id(f) not in used])


def scan(passages):
    """Check each 'from A to B' range against the nearest stated change.

    Speech recognition often splits "costs fell from 100 to 80 million. That is a 40% cut."
    into separate sentences or passages, so a range without a stated change may borrow it
    from the next sentence when that sentence has no range of its own.
    """
    rows = list(units(passages))
    results = []
    for n, row in enumerate(rows):
        sentence = row["text"]
        for a, b in row["pairs"]:
            stated = min(row["stated"], key=lambda f: min(abs(f.start-b.end), abs(a.start-f.end)), default=None)
            source, label, follow = sentence, None, None
            if not stated and not any(p.search(sentence) for p, _, _ in MULTIPLES) and n+1 < len(rows):
                after = rows[n+1]
                if not after["pairs"] and len(after["stated"]) == 1:
                    follow, stated, source = after, after["stated"][0], after["text"]
            approximate, sign = False, 0
            if stated:
                approximate = bool(APPROX.search(source[max(0, stated.start-25):stated.end+12]))
                sign = direction(source[max(0, stated.start-30):stated.end+40])
            else:
                for pattern, change, name in MULTIPLES:
                    if pattern.search(sentence):
                        stated = Figure(0, 0, name, change.copy_abs(), None, True, False, "")
                        sign, label = (1 if change > 0 else -1), "stated " + name
            result, formula, explanation = compare(a, b, stated, approximate, sign,
                " The underlying amounts remain unverified until comparable records are found.", label)
            if label:
                explanation = explanation.replace("The stated stated ", "The stated ")
            quote = sentence.strip() + (" " + follow["text"].strip() if follow else "")
            results.append(dict(index=row["index"], stated_index=follow["index"] if follow else row["index"],
                                quote=quote[:600], before=a.raw, after=b.raw,
                                stated=stated.raw if stated else None, result=result, formula=formula,
                                explanation=explanation, approximate=approximate))
    return results


def check(text):
    return scan([(0, text)])


def review(body):
    numbers = []
    for passage in body.passages:
        for f in figures(passage.text):
            year = (not (f.percent or f.points or f.scale or f.currency) and f.number == f.number.to_integral()
                    and 1900 <= f.number <= 2100)
            numbers.append(dict(index=passage.index, text=f.raw,
                                kind="percentage" if f.percent or f.points else "year" if year else "amount"))
    return dict(checks=scan([(p.index, p.text) for p in body.passages]), figures=numbers[:400],
                suggestions=suggestions(body.passages), earlier=earlier_matches(body.passages, body.earlier))

# Drafts only. The reviewer decides which statements to check and what to search for.
ATTRIBUTION = re.compile(r"\b(according to|reported|published|announced|confirmed|recorded|approved|signed|passed|launched|established)\b|අනුව|වාර්තා|ප්‍රකාශ කළ|අනුමත කළ|ගැසට්", re.I)
SPECULATION = re.compile(r"\b(i think|i believe|in my opinion|we expect|will|might|would|should|could|predict)\b|මම හිතන|මගේ අදහස|කරාවි|වේවි|බලාපොරොත්තු", re.I)
NAMES = re.compile(r"\b(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+|[A-Z]{2,})\b|ශ්‍රී ලංකා|මහ බැංකුව|අමාත්‍යාංශය|පාර්ලිමේන්තුව")
ASSERTION = re.compile(r"\b(is|are|was|were|has|have|had|grew|rose|fell|reached|became)\b|ඇත|තිබුණ|වුණා|විය|කළා|සිදු", re.I)


def suggestions(passages):
    drafts = {}
    for p in passages:
        for sentence in SENTENCE.split(p.text):
            text = " ".join(sentence.split())
            if len(text) < 8 or len(text) > 600 or "?" in text or SPECULATION.search(text):
                continue
            numeric = bool(figures(text))
            if not (numeric or ATTRIBUTION.search(text) or (ASSERTION.search(text) and NAMES.search(text))):
                continue
            key = text.rstrip(".!").casefold()
            if key in drafts:
                if p.index not in drafts[key]["occurrences"]:
                    drafts[key]["occurrences"].append(p.index)
                continue
            drafts[key] = dict(kind="statistic" if numeric else "assertion", proposition=text,
                               occurrences=[p.index], query=text[:300], names=NAMES.findall(text)[:6])
    return list(drafts.values())[:40]


def _terms(text):
    stop = {"that", "this", "which", "from", "have", "were", "with", "they", "their", "according",
            "than", "said", "සඳහා", "කරන", "සිට", "අනුව", "සමඟ"}
    return {t for t in re.findall(r"[a-z]+|[\u0d80-\u0dff\u200d]+", text.casefold())
            if len(t) >= 4 and t not in stop and t not in SCALES}


def compare_passage(proposition, excerpt):
    """Surface overlaps, never promote a matching date or number into a factual verdict."""
    if not proposition.strip() or not excerpt.strip():
        return None
    def key(f):
        return f.value, f.percent, f.points, f.currency
    found = {key(f) for f in figures(excerpt)}
    spoken = figures(proposition)
    return dict(matched=[f.raw for f in spoken if key(f) in found][:12],
                absent=[f.raw for f in spoken if key(f) not in found][:12],
                shared=sorted(_terms(proposition) & _terms(excerpt))[:8])


def earlier_matches(passages, earlier):
    if not earlier.strip():
        return []
    before = _terms(earlier)
    rows = []
    for p in passages:
        terms = _terms(p.text)
        shared = before & terms
        if len(shared) < 2 or len(shared) / len(terms | before) < .2:
            continue
        overlap = compare_passage(p.text, earlier)
        rows.append(dict(index=p.index, **overlap))
    return rows[:10]
