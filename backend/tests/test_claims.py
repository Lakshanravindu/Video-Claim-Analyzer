import pytest
from fastapi.testclient import TestClient

from backend.app import claims, main


@pytest.mark.parametrize("text,result,phrase",[
    ("We reduced the annual cost from 100 million to 80 million, a 40% reduction.","conflict","imply 20%"),
    ("Unemployment fell from 8% to 6%, a 50% reduction.","conflict","25% relative (2 percentage points)"),
    ("Unemployment fell from 8% to 6%, a 2 percentage point drop.","consistent",""),
    ("Unemployment fell from 8% to 6%, a 2% drop.","inconclusive","percentage points"),
    ("Costs went from 100 to 120 million, a 20% reduction.","conflict","opposite direction"),
    ("Costs went from Rs. 5 crore to 6 crore, roughly a 20% increase.","consistent","approximate"),
    ("Costs went from Rs. 5 crore to $6 crore, a 20% increase.","inconclusive","currencies"),
    ("Exports doubled from 3 billion to 6 billion.","consistent","doubling"),
    ("Prices rose from 4.5 to 45.","computed","No stated change"),
    ("වියදම රුපියල් මිලියන 100 සිට මිලියන 80 දක්වා සියයට 40 කින් අඩු කළා.","conflict","imply 20%"),
    ("ආදායම ලක්ෂ 50 සිට ලක්ෂ 75 දක්වා 50% කින් වැඩි වුණා.","consistent",""),
])
def test_stated_arithmetic(text,result,phrase):
    rows=claims.check(text)
    assert len(rows)==1
    assert rows[0]["result"]==result and phrase in rows[0]["explanation"]


def test_stated_change_in_next_passage():
    body=claims.Passages(passages=[dict(index=0,text="Last year we promised to keep costs the same."),
        dict(index=1,text="This year costs fell from 100 million to 80 million."),
        dict(index=3,text="That is a 40% reduction.")])
    rows=claims.review(body)["checks"]
    assert len(rows)==1 and rows[0]["index"]==1 and rows[0]["stated_index"]==3
    assert rows[0]["result"]=="conflict" and "40% reduction" in rows[0]["quote"]
    assert claims.check("Costs fell from 100 to 80. Inflation was 5% and growth 2%.")[0]["result"]=="computed"


def test_figures_and_scales():
    found={f.raw:f.value for f in claims.figures("Rs. 1,00,000 rose to 2 lakh and 3 කෝටි, then 4.5 billion")}
    assert found=={"Rs. 1,00,000":100000,"2 lakh":200000,"3 කෝටි":30000000,"4.5 billion":4500000000}
    assert not claims.check("Mr. Silva spoke in 2024 about 12 schools.")


def test_numbers_route_is_local_and_free():
    with TestClient(main.app) as client:
        main.jobs["n"]=main.Job(token="t",status="done",result=dict(mode="political",tier="free",
            duration_sec=6,segments=[]))
        h={"Authorization":"Bearer t"}
        body=dict(passages=[dict(index=0,text="Spending fell from 100 to 80 million, a 40% cut in 2024.")])
        r=client.post("/api/jobs/n/numbers",json=body,headers=h).json()
        assert r["checks"][0]["result"]=="conflict"
        assert {"year","percentage","amount"}<={f["kind"] for f in r["figures"]}
        assert client.post("/api/jobs/n/numbers",json=body).status_code==404
        main.jobs["n"].result["mode"]="practice"
        assert client.post("/api/jobs/n/numbers",json=body,headers=h).status_code==403
        main.jobs.pop("n")
