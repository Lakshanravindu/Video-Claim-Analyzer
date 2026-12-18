import subprocess
import time
import pytest
from fastapi.testclient import TestClient
from backend.app import main


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "TEMP", tmp_path / "jobs")
    with TestClient(main.app) as browser:
        yield browser
    assert not list(main.TEMP.iterdir())


def submit(client, payload, name="test.mp4", consent=True):
    return client.post("/api/jobs", data={"mode":"practice","consent":consent},
                       files={"file":(name,payload,"video/mp4")})


def poll(client, response):
    assert response.status_code == 202, response.text
    job = response.json()
    url = "/api/jobs/" + job["job_id"]
    headers = {"Authorization":"Bearer " + job["token"]}
    assert client.get(url).status_code == 404
    for _ in range(1200):  # up to 60 s on a cold start (MediaPipe and FFmpeg load)
        result = client.get(url, headers=headers).json()
        if result["status"] != "processing":
            assert not list(main.TEMP.iterdir())
            return url, headers, result
        time.sleep(.05)
    pytest.fail("Processing did not finish")


def sample(path, seconds=3):
    subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=s=160x120:r=5",
                    "-f","lavfi","-i","sine=frequency=440","-af",
                    "volume=enable='between(t,1,2)':volume=0","-t",str(seconds),
                    "-c:v","mpeg4","-c:a","aac",str(path)], check=True)
    return path.read_bytes()


def test_valid(client,tmp_path):
    url,h,state=poll(client,submit(client,sample(tmp_path/"ok.mp4")))
    assert state["status"]=="done",state
    result=client.get(url+"/results",headers=h).json()
    assert result["duration_sec"]==pytest.approx(3,abs=.1)
    assert result["quiet_intervals"][0]["start_sec"]==pytest.approx(1,abs=.1)
    assert client.get(url+"/results",headers=h).json()==result
    assert client.delete(url,headers=h).status_code==204
    assert client.get(url,headers=h).status_code==404


def test_unindexed_webm(client):
    stream = subprocess.check_output(["ffmpeg","-v","error","-f","lavfi","-i",
        "color=s=160x120:r=5","-f","lavfi","-i","sine","-t","2",
        "-c:v","libvpx","-c:a","libopus","-f","webm","pipe:1"])
    _,_,state=poll(client,submit(client,stream,"camera.webm"))
    assert state["status"]=="done",state


def test_invalid(client, monkeypatch):
    assert submit(client,b"test","x.exe").status_code==415
    assert submit(client,b"test",consent=False).status_code==422
    assert poll(client,submit(client,b"bad video"))[2]["status"]=="failed"
    monkeypatch.setattr(main.media,"MAX_BYTES",10)
    assert submit(client,b"x"*11).status_code==413


def test_duration(client,tmp_path,monkeypatch):
    monkeypatch.setattr(main.media,"MAX_SECONDS",1)
    assert "duration" in poll(client,submit(client,sample(tmp_path/"long.mp4")))[2]["error"]


def test_cancel(client,monkeypatch):
    def delayed(path,cancel):
        assert cancel.wait(3)
        return {}
    monkeypatch.setattr(main.media,"inspect_video",delayed)
    j=submit(client,b"test").json()
    url="/api/jobs/"+j["job_id"]
    assert client.delete(url,headers={"Authorization":"Bearer "+j["token"]}).status_code==204
    assert not list(main.TEMP.iterdir())


def test_expiry(client):
    url,h,_=poll(client,submit(client,b"test"))
    main.jobs[url.split("/")[-1]].touched -= main.TTL + 1
    assert client.get(url,headers=h).status_code==404


def test_search_requires_consent_and_free_config(client, monkeypatch):
    import httpx
    calls = []
    async def fake(self, url, **kwargs):
        calls.append(kwargs["json"])
        return httpx.Response(200, request=httpx.Request("POST",url), json={"results":[
            {"url":"javascript:alert(1)"}, {"title":"Record","url":"https://example.org"}]})
    monkeypatch.setattr(httpx.AsyncClient,"post",fake)
    monkeypatch.setenv("TAVILY_API_KEY","test")
    query = {"query":"public record","consent":False}
    assert client.post("/api/search",json=query).status_code == 422
    query["consent"] = True
    monkeypatch.setenv("ALLOW_PAID_SEARCH","true")
    assert client.post("/api/search",json=query).status_code == 503
    assert not calls
    monkeypatch.setenv("ALLOW_PAID_SEARCH","false")
    response = client.post("/api/search",json=query)
    assert len(response.json()) == 1
    assert calls[0]["search_depth"] == "basic"
