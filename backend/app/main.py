"""Single-worker ASGI service for the shared live simulation."""
import asyncio
from contextlib import asynccontextmanager
import json
from pathlib import Path
from time import monotonic

import anyio
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .experiments import Jobs, OUTPUT
from .models import ClockSpeed, ServerPresetRequest, SimConfig, State, TaskRequest, presets
from .simulation import Simulation


class Live:
    def __init__(self, interval):
        self.sim = Simulation()
        self.interval = interval
        self.timer = None
        self.listeners = set()
        self.speed = 1
        self.elapsed = 0.0
        self.started_at = None

    def state(self):
        elapsed = self.elapsed
        if self.started_at is not None:
            elapsed += monotonic() - self.started_at
        return dict(**self.sim.last, running=self.timer is not None, speed=self.speed, elapsed_seconds=elapsed)

    def step(self):
        self.sim.step()
        state = self.state()
        for queue in tuple(self.listeners):
            if queue.full():
                self.listeners.remove(queue)
                queue.get_nowait()
                queue.put_nowait(None)
            else:
                queue.put_nowait(state)
        return state

    async def tick(self):
        while True:
            await asyncio.sleep(self.interval / self.speed)
            self.step()

    def stop(self):
        if self.timer is not None:
            self.elapsed += monotonic() - self.started_at
            self.started_at = None
            self.timer.cancel()
            self.timer = None


def create_app(directory=OUTPUT, interval=1.0):
    live = Live(interval)
    jobs = Jobs(directory)

    @asynccontextmanager
    async def lifespan(app):
        yield
        live.stop()
        if jobs.worker is not None:
            await jobs.worker

    app = FastAPI(title="Penguin workload simulation", version="1.0", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"],
                       allow_methods=["GET", "POST", "PUT"], allow_headers=["Content-Type"])

    @app.get("/", include_in_schema=False)
    async def dashboard():
        return FileResponse(Path(__file__).with_name("dashboard.html"))

    @app.get("/sim/config")
    async def get_config() -> SimConfig:
        return live.sim.config

    @app.put("/sim/config")
    async def set_config(config: SimConfig) -> SimConfig:
        live.stop()
        live.sim = Simulation(config)
        live.elapsed = 0.0
        return config

    @app.get("/sim/presets")
    async def get_presets():
        return presets()

    @app.get("/sim/state")
    async def state() -> State:
        return live.state()

    @app.post("/sim/tasks", status_code=201)
    async def enqueue_task(task: TaskRequest) -> State:
        live.sim.enqueue(task)
        return live.state()

    @app.put("/sim/servers")
    async def preset_servers(body: ServerPresetRequest) -> State:
        live.stop()
        try:
            live.sim.preset_servers(body.servers)
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        return live.state()

    @app.post("/sim/start")
    async def start() -> State:
        if live.timer is None:
            live.started_at = monotonic()
            live.timer = asyncio.create_task(live.tick())
        return live.state()

    @app.post("/sim/stop")
    async def stop() -> State:
        live.stop()
        return live.state()

    @app.post("/sim/reset")
    async def reset() -> State:
        live.stop()
        live.sim = Simulation(live.sim.config)
        live.elapsed = 0.0
        return live.state()

    @app.put("/sim/speed")
    async def speed(clock: ClockSpeed) -> State:
        live.speed = clock.multiplier
        return live.state()

    @app.post("/sim/step")
    async def step() -> State:
        if live.timer is not None:
            raise HTTPException(409, "Stop the running clock before stepping.")
        return live.step()

    @app.websocket("/ws/state")
    async def stream(ws: WebSocket):
        queue = asyncio.Queue(maxsize=256)
        live.listeners.add(queue)
        try:
            await ws.accept()
            async with anyio.create_task_group() as group:
                async def watch_disconnect():
                    while (await ws.receive())["type"] != "websocket.disconnect":
                        pass
                    group.cancel_scope.cancel()

                group.start_soon(watch_disconnect)
                try:
                    while True:
                        message = await queue.get()
                        if message is None:
                            await ws.close(code=1013)
                            break
                        await ws.send_json(message)
                except WebSocketDisconnect:
                    pass
                finally:
                    group.cancel_scope.cancel()
        finally:
            live.listeners.discard(queue)

    @app.get("/experiments/latest")
    async def latest():
        try:
            return json.loads((directory / "summary.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            raise HTTPException(404, "Round 3d summary has not been published.")

    @app.post("/experiments/run", status_code=202)
    async def run():
        if jobs.worker is not None and not jobs.worker.done():
            raise HTTPException(409, "A Round 3d experiment is already running.")
        return jobs.start()

    @app.get("/experiments/{job_id}")
    async def job(job_id: str):
        if job_id not in jobs.records:
            raise HTTPException(404, "Unknown experiment job.")
        return jobs.records[job_id]

    return app


app = create_app()
