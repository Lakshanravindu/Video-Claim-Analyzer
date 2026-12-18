"""Question–answer relevance (section 6.1): split compound questions into requested points.

Coverage itself is annotated by the reviewer (Free) or proposed from reviewed words (Standard).
Relevance never explains why something was omitted, nor whether an answer is accurate.
"""
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

ASK = (r"what|when|where|why|who|whom|whose|which|how|do|does|did|is|are|was|were|will|would|can|could|"
       r"should|have|has|had|may|might|tell|describe|explain|give|walk|කවදා|කොහොමද|කෙසේද|ඇයි|කොපමණ|"
       r"කීයද|කීයක්|මොකක්ද|මොනවාද|කවුද|කොහෙද|කුමක්ද|කුමන")
JOIN = re.compile(rf"\s*(?:,\s*)?(?:\band\b|\bor\b|;|සහ|හා)\s+(?=(?:{ASK})(?:ද)?(?![\w\u0d80-\u0dff]))", re.I)
QUESTION = re.compile(r"(?<=[?？])\s+")


class Question(BaseModel):
    question: str = Field(default="", max_length=1000)


def split(question):
    points = []
    for sentence in QUESTION.split(" ".join(question.split())):
        for part in JOIN.split(sentence):
            part = part.strip(" ,;")
            if len(part) < 3:
                continue
            part = part[0].upper() + part[1:]
            if not part.endswith(("?", "？", ".")):
                part += "?" if sentence.rstrip().endswith(("?", "？")) else ""
            points.append(part)
    return points[:6]


router = APIRouter()


@router.post("/api/questions/split")
async def split_route(body: Question):
    return {"points": split(body.question)}
