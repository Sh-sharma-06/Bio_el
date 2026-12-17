"""Per-server state and thermal dynamics for one discrete simulation tick."""

from dataclasses import dataclass, field

from .tasks import Task


AMBIENT_TEMP = 35.0
HEAT_PER_LOAD_UNIT = 0.2


@dataclass
class Server:
    id: int
    temp: float = AMBIENT_TEMP
    battery: float | None = None
    load: int = field(default=0, init=False)
    hard_exposure: int = field(default=0, init=False)
    cooling_rate: float = field(init=False)

    def __post_init__(self) -> None:
        self.cooling_rate = 0.08 if self.id == 3 else 0.15

    @property
    def cpu(self) -> float:
        """One load unit requests one percentage point of CPU capacity."""
        return min(100.0, float(self.load))

    @property
    def health(self) -> str:
        if self.temp >= 65:
            return "Critical"
        if self.temp >= 55:
            return "Warning"
        return "Healthy"

    def assign(self, task: Task) -> None:
        self.load += task.load
        if task.kind == "hard":
            self.hard_exposure += 1

    def tick(self) -> None:
        """Run assigned work for one tick. Load persists until cleared."""
        cooling = self.cooling_rate * (self.temp - AMBIENT_TEMP)
        self.temp += HEAT_PER_LOAD_UNIT * self.load - cooling

    def clear_load(self) -> None:
        """Finish the current batch while retaining cumulative exposure."""
        self.load = 0
