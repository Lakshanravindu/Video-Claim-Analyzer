"""Optional explicit public web search. No automatic searches or paid fallback."""
import os
import time
import re
import ipaddress
from datetime import datetime, timezone
from collections import deque
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import lang

router = APIRouter()
recent: deque[float] = deque()


class SearchRequest(BaseModel):
    query: str = Field(min_length=3, max_length=300)
    consent: bool
    # Prefer Sri Lankan pages (Tavily "country" boost). Other countries' pages can still appear.
    local: bool = False


class Wording(BaseModel):
    query: str = Field(min_length=1, max_length=300)


def safe_link(value):
    if not isinstance(value,str) or any(c.isspace() or c=='\\' for c in value):
        return False
    try:
        url = urlsplit(value)
        host = (url.hostname or "").rstrip(".")
        if url.scheme!='https' or url.username is not None or url.port not in (None,443):
            return False
        if '.' not in host or host.endswith(('.local','.localhost','.internal')):
            return False
        try:
            return ipaddress.ip_address(host).is_global
        except ValueError:
            return not host.split('.')[-1].isdigit()
    except ValueError:
        return False


def passage(row, query):
    """Find a bounded contiguous window of page text, never use the search snippet as evidence."""
    raw = ' '.join(str(row.get("raw_content") or "")[:180000].split())
    if not raw:
        return "", ""
    terms = set(re.findall(r"[\w\u0d80-\u0dff]+",query.lower()))
    terms = {w for w in terms if len(w)>2 or w.isdigit()}
    def relevance(i):
        window=raw[i:i+850].lower()
        return sum(2 if w.isdigit() else 1 for w in terms if w in window)
    best=max(range(0,len(raw),400), key=relevance)
    return raw[best:best+850], f"Page text, characters {best+1}–{min(best+850,len(raw))}"


def sources(rows,query):
    seen=set()
    for row in rows[:5]:
        link=row.get('url')
        if not safe_link(link) or link in seen:
            continue
        seen.add(link)
        excerpt,locator=passage(row,query)
        host=urlsplit(link).hostname
        yield dict(title=str(row.get('title') or host)[:180], url=link, publisher=host,
                   language=lang.script(excerpt or str(row.get("content") or "")), local=host.endswith(".lk"),
                   published=str(row.get("published_date") or "")[:65],
                   retrieved_at=datetime.now(timezone.utc).isoformat(timespec='seconds'),
                   snippet=str(row.get("content") or "")[:300], excerpt=excerpt, locator=locator)


@router.post("/api/search")
async def search(body: SearchRequest):
    key = os.getenv("TAVILY_API_KEY")
    query = body.query.strip()
    if not body.consent or len(query) < 3:
        raise HTTPException(422, "Confirm the public query first.")
    if not key or os.getenv("ALLOW_PAID_SEARCH", "false").lower() != "false":
        raise HTTPException(503, "Configure a free Tavily key and disable paid search.")
    now = time.monotonic()
    while recent and now - recent[0] > 60:
        recent.popleft()
    if len(recent) >= 5:
        raise HTTPException(429, "Please wait a minute before searching again.")
    recent.append(now)
    async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
        try:
            response = await client.post("https://api.tavily.com/search",
                headers={"Authorization": "Bearer " + key},
                json={"query":query, "search_depth":"basic", "max_results":5, "topic":"general",
                      **({"country":"sri lanka"} if body.local else {}),
                      "auto_parameters":False, "include_answer":False,
                      "include_raw_content":"text","include_published_date":True})
            response.raise_for_status()
            rows = response.json()["results"]
            return list(sources(rows, query))
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            raise HTTPException(502, "Search unavailable. Check the free quota or try later.") from None


@router.post("/api/search/variants")
def variants(body: Wording):
    """Alternate spellings to search, computed locally. Nothing is sent anywhere."""
    return dict(variants=lang.variants(body.query))
