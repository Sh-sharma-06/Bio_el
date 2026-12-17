import json
from collections import Counter
from functools import partial
from time import monotonic, sleep

import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.app.models import DEFAULT_CONFIG
from backend.sim.experiment import run_policy
from backend.sim.scheduler import GuardedPenguin, Weights
from backend.sim.tasks import TaskGenerator


@pytest.mark.parametrize("mode", ["lifetime", "batch"])
def test_ten_round_socket_replays_cli(mode):
    config = DEFAULT_CONFIG.model_dump() | dict(clearing_mode=mode, seed=1001, arrivals_per_round=5,
                                               hard_probability=0.7, T=1)
    rng = TaskGenerator(config["seed"], config["hard_probability"], config["arrivals_per_round"])
    workload = [rng.generate_round() for _ in range(10)]
    direct = []
    factory = partial(GuardedPenguin, weights=Weights(1, 1, 0), rotation_interval=1)
    expected = run_policy(factory, workload, task_lifetime=4 if mode=="lifetime" else None,
                          clear_every=5, trace=direct, log_guard=True, server_count=10)
    exposure = Counter()
    blocked = 0
    with TestClient(create_app()) as c:
        assert c.put("/sim/config", json=config).status_code == 200
        with c.websocket_connect("/ws/state") as ws:
            for arrivals, trace in zip(workload, direct):
                step = c.post("/sim/step").json()
                msg = ws.receive_json()
                assert msg == step == c.get("/sim/state").json()
                assert msg["round"] == trace["round"]
                assert msg["incoming_tasks"] == [dict(type=t.kind, units=t.load) for t in arrivals]
                for a in trace["assignments"]:
                    exposure[a["server"]] += a["kind"] == "hard"
                for s, temp, load in zip(msg["servers"], trace["temperatures"], trace["remaining_load"]):
                    assert s["temp"] == temp and s["load"] == load
                    assert s["cpu"] == min(100, load) and s["hard_exposure"] == exposure[s["id"]]
                    assert s["health"] == ("Critical" if temp >= 65 else "Warning" if temp >= 55 else "Healthy")
                assert msg["overheating_now"] == [i for i,t in enumerate(trace["temperatures"],1) if t>=65]
                assert {(t["from"],t["to"],t["units"]) for t in msg["transfers"] if not t["blocked_by_guard"]} == {
                    (t["source"],t["target"],t["units"]) for t in trace["transfers"]}
                assert msg["transfers_proposed"] == len(msg["transfers"])
                assert msg["transfers_blocked"] == sum(t["blocked_by_guard"] for t in msg["transfers"])
                blocked += msg["transfers_blocked"]
                assert msg["rotation_event"]
        assert blocked == expected["guard_blocked"]


def test_controls_presets_validation_and_saturation():
    with TestClient(create_app(interval=0.05)) as c:
        cfg = c.get("/sim/config").json()
        presets = c.get("/sim/presets").json()
        assert cfg == presets["schedulers"]["recommended"]
        assert cfg | presets["workloads"]["stress"] == cfg
        assert c.put("/sim/config", json=cfg | {"T":0}).status_code == 422
        assert c.get("/sim/config").json() == cfg
        with c.websocket_connect("/ws/state") as ws:
            assert c.post("/sim/start").json()["running"]
            assert ws.receive_json()["round"] == 1
            assert c.post("/sim/step").status_code == 409
            assert not c.post("/sim/stop").json()["running"]
        assert c.post("/sim/reset").json()["round"] == 0
        assert c.put("/sim/config", json=cfg | dict(arrivals_per_round=200,hard_probability=1)).status_code == 200
        saturated_frame = c.post("/sim/step").json()
        assert len(saturated_frame["servers"]) == 10
        assert saturated_frame["saturated"]
        assert c.get("/openapi.json").status_code == 200
        assert "hard_exposure" in c.get("/").text
        assert c.options("/sim/config", headers={"Origin":"http://localhost:5173",
                         "Access-Control-Request-Method":"PUT"}).headers["access-control-allow-origin"]=="http://localhost:5173"


def test_background_experiment_and_latest(tmp_path):
    from backend.app.experiments import OUTPUT
    plan = json.loads((OUTPUT/"preregistered.json").read_text())
    plan.update(first_seed=1000, last_seed=1001, rounds=6)
    plan["cells_D_arrivals_probability"] = {"old":[[4,2,0.3]],"new":[[6,100,1.0]]}
    (tmp_path/"preregistered.json").write_text(json.dumps(plan))
    with TestClient(create_app(tmp_path)) as c:
        assert c.get("/experiments/latest").status_code == 404
        queued = c.post("/experiments/run")
        assert queued.status_code == 202
        path = "/experiments/"+queued.json()["job_id"]
        deadline = monotonic()+15
        while monotonic()<deadline:
            job = c.get(path).json()
            if job["status"] in ("completed","failed"):
                break
            sleep(0.02)
        assert job["status"] == "completed", job
        assert job["completed_cells"] == 2 and job["progress"] == 1
        assert job["saturated"] and len(job["skipped_cells"]) == 1
        assert job["results"] == c.get("/experiments/latest").json()
        assert len(job["results"]["results"]) == 9
        assert c.get("/experiments/missing").status_code == 404
@pytest.mark.parametrize("mode", ["batch", "lifetime"])
def test_manual_fifo_duration_and_decision(mode):
    with TestClient(create_app()) as client:
        config = client.get("/sim/config").json()
        client.put("/sim/config", json=config | dict(arrivals_per_round=0, clearing_mode=mode, clear_every=1))
        for name, load in [("Render", 30), ("Export", 10)]:
            response = client.post("/sim/tasks", json=dict(name=name, load=load, duration=2))
            assert response.status_code == 201
        with client.websocket_connect("/ws/state") as ws:
            for i, total in enumerate([30, 10, 0], 1):
                frame = client.post("/sim/step").json()
                assert ws.receive_json() == frame
                assert sum(s["load"] for s in frame["servers"]) == total
                if i <= 2:
                    record = frame["recent_assignments"][0]
                    assert record["task"]["name"] == ("Render" if i == 1 else "Export")
                    assert len(record["candidates"]) == 10
                    dest = next(c for c in record["candidates"] if c["id"] == record["server"])
                    assert dest["eligible"] and dest["with_task"] == record["actual_temp"]
                    assert dest["with_task"] - dest["without_task"] == pytest.approx(0.2 * record["task"]["load"])
        assert client.post("/sim/reset").json()["recent_assignments"] == []
        assert client.post("/sim/tasks", json=dict(name=" ", load=0, duration=-1)).status_code == 422


def test_preset_servers_updates_state_and_preserves_step_invariants():
    with TestClient(create_app()) as client:
        config = client.get("/sim/config").json()
        client.put("/sim/config", json=config | dict(arrivals_per_round=0))
        presets = [
            dict(id=i, temp=70.0 if i <= 3 else 36.0, load=25 if i <= 3 else 0, hard_exposure=2 if i <= 3 else 0)
            for i in range(1, 11)
        ]
        state = client.put("/sim/servers", json=dict(servers=presets)).json()
        assert state["servers"][0]["temp"] == 70.0
        assert state["servers"][0]["health"] == "Critical"
        assert state["servers"][3]["temp"] == 36.0
        assert client.post("/sim/tasks", json=dict(name="Heavy render", load=40, duration=2)).status_code == 201
        stepped = client.post("/sim/step").json()
        record = stepped["recent_assignments"][0]
        assert record["server"] == 4
        assert "Heavy/hard burden" in record["reason"]
        assert "Excluded 3 hottest server(s)" in record["reason"]
        assert client.put("/sim/servers", json=dict(servers=[dict(id=1, temp=40, load=0), dict(id=1, temp=45, load=0)])).status_code == 422


def test_queued_task_lifecycle_tracks_working_temp_rise_and_shift():
    with TestClient(create_app()) as client:
        config = client.get("/sim/config").json()
        client.put("/sim/config", json=config | dict(arrivals_per_round=0, T=2))
        assert client.post("/sim/tasks", json=dict(name="Heavy sim", load=80, duration=4)).status_code == 201
        r1 = client.post("/sim/step").json()
        task = r1["tracked_tasks"][0]
        assert task["name"] == "Heavy sim"
        assert task["assigned_server"] == 1
        assert task["status"] == "working"
        assert task["temp_rise"] > 0
        assert task["holdings"] == {"1": 80}
        r2 = client.post("/sim/step").json()
        task2 = r2["tracked_tasks"][0]
        assert task2["status"] == "working"
        assert task2["peak_temp"] > 55.0
        assert any(not m["blocked_by_guard"] for m in task2["movements"])
        assert len(task2["holdings"]) == 2
        client.post("/sim/step")
        r4 = client.post("/sim/step").json()
        assert r4["tracked_tasks"][0]["status"] == "completed"
        assert r4["tracked_tasks"][0]["remaining_rounds"] == 0
