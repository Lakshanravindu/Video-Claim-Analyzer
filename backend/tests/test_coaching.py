import json
import time
import subprocess

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import main, coaching


@pytest.fixture
def studio(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    monkeypatch.setenv("OPENAI_API_KEY", "mock-only")
    monkeypatch.setattr(coaching, "MAX_CENTS", 30)
    with TestClient(main.app) as client:
        job = main.Job(status="done", result=dict(mode="practice",tier="standard",
            duration_sec=15, question="What did you do?",profile={}, segments=[
                dict(start_sec=0,end_sec=6,text="I tested it."),
                dict(start_sec=7,end_sec=15,text="Private material")]))
        main.jobs["test"] = job
        client.headers["Authorization"] = "Bearer " + job.token
        yield client, job


@pytest.fixture
def fake(monkeypatch):
    calls = []
    async def send(self, url, **kwargs):
        body = kwargs["json"]
        calls.append(body)
        assert body["model"]=="gpt-6.3-astra" and body["tools"]==[]
        assert body["store"] is False and body["max_output_tokens"]<=1800
        note = dict(segment=0,quote="tested",explanation="Show the result.",exercise="Add one example.")
        points = [dict(point=p,coverage=c,segment=0,quote=q,explanation="x") for p,c,q in
                  (("What did you do?","answered","tested"),("Extra","answered","invented"))]
        feedback = dict(coverage="partial",missing="Result",improvements=[note],strengths=[],points=points,
            ratings=[dict(segment=0,quote="tested",dimension=key,rating=3,reason="Clear example")
                     for key in coaching.WEIGHTS],rewrite="I tested it.",
            follow_up="What changed?",practice_plan=["Try again."])
        return httpx.Response(200, request=httpx.Request("POST",url),
            json=dict(status="completed",usage=dict(input_tokens=1000,output_tokens=500,
                input_tokens_details=dict(cached_tokens=100,cache_write_tokens=50),
                output_tokens_details=dict(reasoning_tokens=100)),
                output=[dict(type="message",content=[dict(type="output_text",text=json.dumps(feedback))])]))
    monkeypatch.setattr(httpx.AsyncClient,"post",send)
    return calls


def preview(client,limit=20):
    return client.post("/api/jobs/test/estimate",json=dict(limit_cents=limit,
        segments=[dict(index=0,text="I tested it.")]))


def confirm(client,quote,consent=True):
    return client.post("/api/jobs/test/coach",json=dict(quote_id=quote["quote_id"],consent=consent))


def test_guardrails(studio,fake):
    client,job=studio
    q=preview(client,1).json()
    assert not q["allowed"]
    assert confirm(client,q).status_code==409
    q=preview(client).json()
    assert confirm(client,q,False).status_code==403
    assert not fake
    response=confirm(client,q).json()
    assert response["feedback"]["score"]==75
    assert [p["coverage"] for p in response["feedback"]["points"]]==["answered"]
    assert '"question_points":["What did you do?"]' in fake[0]["input"]
    assert response["cost_usd"]==pytest.approx(.02734)
    assert "Private material" not in str(fake[0])
    assert confirm(client,q).status_code==409
    repeat=preview(client).json()
    assert repeat["cached"] and not repeat["maximum_usd"]
    assert confirm(client,repeat).json()["cost_usd"]==0
    assert len(fake)==1


def test_locked(studio,fake,monkeypatch):
    client,job=studio
    monkeypatch.delenv("OPENAI_API_KEY")
    assert confirm(client,preview(client).json()).status_code==503
    job.result["tier"]="free"
    assert preview(client).status_code==403
    job.result.update(tier="standard",mode="political")
    assert preview(client).status_code==403
    client.headers["Authorization"]="Bearer invalid"
    assert preview(client).status_code==404
    assert not fake


def test_unknown_billing_blocks_retry(studio,monkeypatch):
    async def fail(*args,**kwargs):
        raise httpx.ReadTimeout("synthetic")
    monkeypatch.setattr(httpx.AsyncClient,"post",fail)
    client,_=studio
    receipt=confirm(client,preview(client).json()).json()
    assert receipt["cost_usd"] is None and receipt["reserved_usd"]>0
    assert not preview(client).json()["allowed"]


def test_discard_unattributed_feedback(studio, fake):
    client,_=studio
    q=client.post("/api/jobs/test/estimate",json=dict(limit_cents=20,
        segments=[dict(index=0,text="Different answer")])).json()
    receipt=confirm(client,q).json()
    assert "feedback" not in receipt and receipt["cost_usd"]>0


def test_cumulative_limit_and_stale_quote(studio,fake):
    client,job=studio
    old=preview(client).json()
    q=preview(client).json()
    assert confirm(client,old).status_code==409
    job.ledger.spent=coaching.UNIT//10
    q=preview(client,15).json()
    assert not q["allowed"]
    assert confirm(client,q).status_code==409
    assert not fake


def test_loop(studio,fake,tmp_path,monkeypatch):
    client,_=studio
    video=tmp_path/"answer.mp4"
    subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=s=160x120:r=5",
        "-f","lavfi","-i","sine","-t","2","-c:v","mpeg4","-c:a","aac",str(video)],check=True)
    monkeypatch.setattr(main.speech,"transcribe",lambda *args:([dict(
        start_sec=0,end_sec=1.8,text="I test.",words=[])],""))
    job=client.post("/api/jobs",data=dict(mode="practice",consent=True,
        question="What did you do?",tier="standard",transcript=True),
        files={"file":("answer.mp4",video.read_bytes())}).json()
    key=job["job_id"]
    url="/api/jobs/"+key
    client.headers["Authorization"]="Bearer "+job["token"]
    for _ in range(1200):  # up to 60 s on a cold start (MediaPipe and FFmpeg load)
        if client.get(url).json()["status"]=="done":
            break
        time.sleep(.05)
    assert client.get(url+"/results").json()["segments"][0]["text"]=="I test."
    assert not fake
    q=client.post(url+"/estimate",json=dict(limit_cents=20,
        segments=[dict(index=0,text="I tested it.")])).json()
    assert not fake
    answer=client.post(url+"/coach",json=dict(quote_id=q["quote_id"],consent=True)).json()
    assert answer["feedback"]["follow_up"]=="What changed?"
    assert client.delete(url).status_code==204
    assert client.get(url).status_code==404
