"""Work arriving in one simulation round."""

from dataclasses import dataclass, field
from random import Random
from typing import Literal


@dataclass(frozen=True)
class Task:
    kind: Literal["easy", "hard"]

    def __post_init__(self) -> None:
        if self.kind not in ("easy", "hard"):
            raise ValueError("kind must be easy or hard")

    @property
    def load(self) -> int:
        return 25 if self.kind == "hard" else 5


@dataclass
class TaskGenerator:
    seed: int | None = None
    hard_probability: float = 0.3
    arrivals_per_round: int = 1
    _rng: Random = field(init=False, repr=False)

    def __post_init__(self) -> None:
        if not 0 <= self.hard_probability <= 1:
            raise ValueError("hard_probability must be between 0 and 1")
        if not isinstance(self.arrivals_per_round, int) or self.arrivals_per_round < 0:
            raise ValueError("arrivals_per_round must be a nonnegative integer")
        self._rng = Random(self.seed)

    def generate_round(self) -> list[Task]:
        return [
            Task("hard" if self._rng.random() < self.hard_probability else "easy")
            for _ in range(self.arrivals_per_round)
        ]
