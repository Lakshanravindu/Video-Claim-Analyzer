import json

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import main, coaching, facts, search


QUOTE="Costs fell from 100 to 80 million."
CLAIM="Annual costs fell by 20 percent."
PAGE="The annual cost was 100 million in 2023 and 80 million in 2024."
BASE="/api/jobs/p"
TURNS=[dict(index=0, text="How did costs change?",role="question"),
       dict(index=1,text=QUOTE,role="speaker"),dict(index=2,text=QUOTE,role="speaker")]
BODY=dict(turns=TURNS,context=dict(event="2024-11-20",earlier="We will maintain costs."),
          limit_cents=30)
FINDING=dict(occurrences=[1],proposition=CLAIM,query="annual cost",alternate_query="",kind="statistic")


@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setattr(main,"TEMP",tmp_path/"jobs")
    monkeypatch.setattr(search,"recent",search.deque())
    monkeypatch.setattr(coaching,"MAX_CENTS",30)
    monkeypatch.setenv("OPENAI_API_KEY","mock")
    monkeypatch.setenv("TAVILY_API_KEY","mock")
    monkeypatch.setenv("ALLOW_PAID_SEARCH","false")
    with TestClient(main.app) as c:
        main.jobs["p"]=main.Job(token="test",status="done",result=dict(mode="political",
            tier="standard",duration_sec=9,segments=[dict(start_sec=i*3,end_sec=i*3+3) for i in range(3)]))
        c.headers["Authorization"]="Bearer test"
        yield c


def assessment(source="S1",quote=PAGE,stance="supports",verdict="supported"):
    return dict(assessments=[dict(id=0,verdict=verdict,explanation="Comparable figures.",
        strength="high",reason="Annual report.",citations=[dict(source=source,quote=quote,
        stance=stance,language="en",limitation="One record.")])])


@pytest.fixture
def provider(monkeypatch):
    calls=[]
    async def send(self,url,**kwargs):
        data=kwargs["json"]
        calls.append(data)
        if "tavily" in url:
            assert data["search_depth"]=="basic" and data["include_raw_content"]=="text"
            reply=dict(results=[dict(url="https://example.org/report",title="Annual report",
                content="snippet",raw_content=PAGE),dict(url="https://example.com",content=PAGE)])
        else:
            assert data["tools"]==[] and data["model"]=="gpt-6.3-astra"
            assert "quiet_intervals" not in data["input"]
            kind=data["text"]["format"]["name"]
            raw=dict(claims=[FINDING,{**FINDING,"occurrences":[2]}, {**FINDING,"occurrences":[0]}],
                comparisons=[dict(first=-1,second=1,category="changed_policy",difference="Changed",limitations="Budget scope")],
                answers=[dict(question=0,response=1,coverage="answered",explanation="Amounts")])
            if kind=="verify":
                raw=assessment()
                assert "snippet" not in data["input"]
            reply=dict(status="completed",usage=dict(input_tokens=1000,output_tokens=300),
                output=[dict(type="message",content=[dict(type="output_text",text=json.dumps(raw))])])
        return httpx.Response(200,request=httpx.Request("POST",url),json=reply)
    monkeypatch.setattr(httpx.AsyncClient,"post",send)
    return calls


def test_review_flow(client,provider):
    def run(stage,body):
        path=BASE+"/facts/"+stage
        price=client.post(path+"/estimate",json=body).json()
        assert price["allowed"]
        approve=dict(quote_id=price["quote_id"],consent=True)
        if stage=="extract":
            assert client.post(BASE+"/facts/verify/confirm",json=approve).status_code==409
        return client.post(path+"/confirm",json=approve).json()
    result=run("extract",BODY)["extract"]
    assert len(result["claims"])==1 and result["claims"][0]["occurrences"]==[1,2]
    assert result["answers"][0]["coverage"]=="answered"
    assert result["comparisons"][0]["first"]==-1
    assert result["comparisons"][0]["category"]=="changed_policy"
    r=client.post(BASE+"/evidence",json=dict(query="annual cost",consent=True)).json()
    assert r["results"][0]["excerpt"]==PAGE
    assert client.post(BASE+"/evidence",json=dict(query="Annual  cost ",consent=True)).json()["cached"]
    target=dict(id=0,occurrences=[1,2],proposition=CLAIM,sources=["S1"])
    report=run("verify",dict(**BODY,targets=[target]))
    assert report["calls"]==2 and report["spent_usd"]==pytest.approx(.04)
    row=report["verify"][0]
    assert row["verdict"]=="supported" and row["strength"]=="medium"
    assert row["citations"][0]["url"]=="https://example.org/report"
    assert row["reviewer"]=="astra" and row["citations"][0]["timing"]=="unknown"
    assert run("verify",dict(**BODY,targets=[target]))["cached"]
    assert len(provider)==3


@pytest.mark.parametrize("bad",[
    dict(source="S99"),dict(quote="An invented passage from a real URL"),
    dict(stance="context"),dict(verdict="contradicted"),dict(verdict="partially_supported")])
def test_rejects_unsupported_verdict(bad):
    row=facts.parse_assessments(json.dumps(assessment(**bad)),
        {0:{"S1":dict(excerpt=PAGE,publisher="example.org")}})[0]
    assert row["verdict"]=="unverifiable"


def test_snippets_and_unowned_sources(client,provider):
    client.post(BASE+"/evidence",json=dict(query="annual cost",consent=True))
    for sid in ("S2","unknown"):
        data=dict(**BODY,targets=[dict(id=0,occurrences=[1],proposition=CLAIM,sources=[sid])])
        assert client.post(BASE+"/facts/verify/estimate",json=data).status_code==422
    assert len(provider)==1


def test_consent_and_mode(client,provider):
    assert client.post(BASE+"/evidence",json=dict(query="example",consent=False)).status_code==422
    path=BASE+"/facts/extract/estimate"
    assert not client.post(path,json={**BODY,"limit_cents":1}).json()["allowed"]
    main.jobs["p"].result["tier"]="free"
    assert client.post(path,json=BODY).status_code==403
    client.headers["Authorization"]="Bearer wrong"
    assert client.post(BASE+"/evidence",json=dict(query="example",consent=True)).status_code==404
    assert not provider


def test_search_failure(client,monkeypatch):
    async def fail(*args,**kwargs):
        raise httpx.ReadTimeout("test")
    monkeypatch.setattr(httpx.AsyncClient,"post",fail)
    r=client.post(BASE+"/evidence",json=dict(query="annual costs",consent=True))
    assert r.status_code==502 and not main.jobs["p"].evidence.results


@pytest.mark.parametrize("a,b,op,expected",[(100,80,"change","-20.00%"),(8,6,"rates","-2 percentage points"),
    (8,6,"rates","-25.00%"),(25,100,"share","25.00%"),(0,80,"change","unavailable"),("0.1","0.2","sum","0.3")])
def test_arithmetic(client,a,b,op,expected):
    result=client.post(BASE+"/calculate",json=dict(before=a,after=b,operation=op))
    assert expected in result.json()["formula"]


def test_calculator_compares_stated_change(client):
    def calc(a,b,op,stated,unit="percent"):
        return client.post(BASE+"/calculate",json=dict(before=a,after=b,operation=op,
            stated=stated,stated_unit=unit)).json()
    assert calc(100,80,"change",40)["result"]=="conflict"
    assert calc(100,80,"change",-20)["result"]=="consistent"
    assert calc(8,6,"rates",2,"points")["result"]=="consistent"
    assert calc(8,6,"rates",50)["result"]=="conflict"


def pages(monkeypatch, rows):
    async def send(self,url,**kwargs):
        assert "tavily" in url
        return httpx.Response(200,request=httpx.Request("POST",url),json=dict(results=rows))
    monkeypatch.setattr(httpx.AsyncClient,"post",send)


def manual(client, **change):
    body=dict(id=0,verdict="supported",explanation="Both figures match.",strength="high",
              reason="Annual report.",event="2024-11-20",
              citations=[dict(source="S1",quote="80 million in 2024",stance="supports")])
    body.update(change)
    return client.post(BASE+"/facts/manual",json=body)


def test_manual_verdict_in_free_mode(client,monkeypatch):
    main.jobs["p"].result["tier"]="free"
    pages(monkeypatch,[dict(url="https://example.org/a",raw_content=PAGE,published_date="2024-02-01"),
                       dict(url="https://news.example.net/b",raw_content="Officials said "+PAGE,
                            published_date="Wed, 01 Jan 2025 10:00:00 GMT")])
    assert client.post(BASE+"/evidence",json=dict(query="annual cost",consent=True)).status_code==200
    row=manual(client).json()
    assert row["status"]=="checked" and row["reviewer"]=="manual"
    assert row["strength"]=="medium" and row["citations"][0]["timing"]=="before_event"
    two=[dict(source="S1",quote="80 million in 2024",stance="supports"),
         dict(source="S2",quote="Officials said",stance="supports")]
    result=manual(client,citations=two).json()
    assert result["strength"]=="high" and result["citations"][1]["timing"]=="after_event"
    assert manual(client,citations=[dict(source="S1",quote="An invented passage here",stance="supports")]).status_code==422
    assert manual(client,citations=[dict(source="S9",quote="80 million in 2024",stance="supports")]).status_code==422
    assert manual(client,verdict="contradicted").status_code==422
    assert manual(client,citations=[]).status_code==422
    assert manual(client,reason="").status_code==422
    assert manual(client,verdict="unverifiable",citations=[],reason="").json()["strength"]=="low"
    late=[dict(source="S2",quote="Officials said",stance="conflicts")]
    assert "published before" in manual(client,verdict="outdated",citations=late).json()["detail"]
    early=[dict(source="S1",quote="80 million in 2024",stance="conflicts")]
    assert manual(client,verdict="outdated",citations=early).status_code==200
    assert manual(client,verdict="outdated",citations=early,event=None).status_code==422


def test_syndicated_copies_count_once(client,monkeypatch):
    long="The national audit office reported that the programme cost 80 million in the 2024 fiscal year."
    pages(monkeypatch,[dict(url="https://example.org/a",raw_content=long),
                       dict(url="https://mirror.example.net/a",raw_content=long)])
    rows=client.post(BASE+"/evidence",json=dict(query="programme cost",consent=True)).json()["results"]
    assert rows[0]["duplicate_of"] is None and rows[1]["duplicate_of"]=="S1"
    both=[dict(source=s,quote="programme cost 80 million",stance="supports") for s in ("S1","S2")]
    assert manual(client,citations=both).json()["strength"]=="medium"


def test_outdated_needs_dated_conflict():
    raw=assessment(verdict="outdated",stance="conflicts")
    pages_={0:{"S1":dict(id="S1",excerpt=PAGE,publisher="example.org",published="2023-01-01")}}
    assert facts.parse_assessments(json.dumps(raw),pages_)[0]["verdict"]=="unverifiable"
    from datetime import date
    row=facts.parse_assessments(json.dumps(raw),pages_,date(2024,1,1))[0]
    assert row["verdict"]=="outdated" and row["citations"][0]["timing"]=="before_event"


def test_local_figure_overlap_is_recomputed_for_cached_queries(client, provider):
    query = dict(query="annual cost", consent=True)
    first = client.post(BASE+"/evidence", json=dict(**query, proposition="Costs reached 80 million.")).json()
    assert first["results"][0]["overlap"]["matched"] == ["80 million"]
    assert first["results"][1]["overlap"] is None
    second = client.post(BASE+"/evidence", json=dict(**query, proposition="Costs reached 70 million.")).json()
    assert second["cached"] and second["results"][0]["overlap"]["absent"] == ["70 million"]
    assert len(provider) == 1 and "proposition" not in provider[0]
