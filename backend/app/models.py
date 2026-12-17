from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SchedulerName = Literal["penguin", "thermal_aware", "round_robin", "least_loaded", "none"]


class SimConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)
    scheduler: SchedulerName
    w1: float = Field(ge=0)
    w2: float = Field(ge=0)
    w3: float = Field(ge=0)
    T: int = Field(ge=1)
    wave_enabled: bool
    guard_enabled: bool
    clearing_mode: Literal["lifetime", "batch"]
    task_lifetime: int = Field(ge=1)
    clear_every: int = Field(ge=1)
    arrivals_per_round: int = Field(ge=0)
    hard_probability: float = Field(ge=0, le=1)
    seed: int


DEFAULT_CONFIG = SimConfig(
    scheduler="penguin", w1=1, w2=1, w3=0, T=2, wave_enabled=True, guard_enabled=True,
    clearing_mode="lifetime", task_lifetime=4, clear_every=5, arrivals_per_round=2,
    hard_probability=0.3, seed=0,
)


def presets():
    changes = {
        "recommended": {}, "full_penguin": dict(w3=1, T=3, guard_enabled=False),
        "wave_off": dict(w3=1, T=3, wave_enabled=False, guard_enabled=False),
        "thermal_aware": dict(scheduler="thermal_aware"), "round_robin": dict(scheduler="round_robin"),
    }
    return {
        "schedulers": {name: DEFAULT_CONFIG.model_copy(update=v) for name, v in changes.items()},
        "workloads": {
            "mild": dict(task_lifetime=5, arrivals_per_round=1, hard_probability=0.3),
            "stress": DEFAULT_CONFIG.model_dump(include={"task_lifetime", "arrivals_per_round", "hard_probability"}),
        },
    }


class ServerState(BaseModel):
    id: int
    temp: float
    cpu: float
    load: int
    health: str
    hard_exposure: int


class IncomingTask(BaseModel):
    type: str
    units: int


class Transfer(BaseModel):
    donor: int = Field(alias="from")
    to: int
    units: int
    blocked_by_guard: bool


class TaskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    details: str = Field(default="", max_length=1000)
    load: int = Field(gt=0, le=10000)
    duration: int = Field(gt=0, le=10000)

    @property
    def kind(self):
        return "hard" if self.load >= 25 else "easy"


class QueuedTask(TaskRequest):
    id: str


class Candidate(BaseModel):
    id: int
    temp: float
    load: int
    exposure: int
    score: float | None
    eligible: bool
    without_task: float
    with_task: float


class Assignment(BaseModel):
    task: QueuedTask
    round: int
    server: int
    scheduler: SchedulerName
    reason: str
    source: Literal["arrival", "queue"] = "queue"
    candidates: list[Candidate]
    actual_temp: float


class TaskMovement(BaseModel):
    round: int
    from_server: int
    to_server: int
    units: int
    blocked_by_guard: bool
    donor_temp: float
    target_temp: float


class TrackedTask(BaseModel):
    id: str
    name: str
    load: int
    duration: int
    kind: Literal["easy", "hard"]
    assigned_round: int
    expiry_round: int
    remaining_rounds: int
    assigned_server: int
    status: Literal["working", "completed"]
    initial_temp: float
    after_assign_temp: float
    current_temp: float
    peak_temp: float
    temp_rise: float
    holdings: dict[int, int]
    movements: list[TaskMovement] = []


class State(BaseModel):
    heat_per_load_unit: float
    queue: list[QueuedTask]
    recent_assignments: list[Assignment]
    round_assignments: list[Assignment] = []
    tracked_tasks: list[TrackedTask] = []
    speed: float
    elapsed_seconds: float
    cooling_efficiency: float | None
    round: int
    scheduler: SchedulerName
    servers: list[ServerState]
    incoming_tasks: list[IncomingTask]
    transfers: list[Transfer]
    transfers_proposed: int
    transfers_blocked: int
    rotation_event: bool
    overheating_now: list[int]
    mean_temp: float
    saturated: bool
    running: bool


class ClockSpeed(BaseModel):
    multiplier: Literal[0.5, 1, 2]


class ServerPresetItem(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: int = Field(ge=1, le=10)
    temp: float = Field(ge=20.0, le=120.0)
    load: int = Field(ge=0, le=10000)
    hard_exposure: int = Field(default=0, ge=0, le=10000)


class ServerPresetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    servers: list[ServerPresetItem] = Field(min_length=1, max_length=10)
