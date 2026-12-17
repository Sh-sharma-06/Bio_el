"""Placement policies for a fixed fleet. Supply servers in ring order."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from copy import copy
from dataclasses import dataclass
from math import isfinite
from operator import attrgetter

from .server import AMBIENT_TEMP, Server
from .tasks import Task


@dataclass(frozen=True)
class Weights:
    temperature: float = 1.0
    load: float = 1.0
    hard_exposure: float = 1.0
    battery: float = 0.0
    health: float = 0.0

    def __post_init__(self) -> None:
        if any(not isfinite(w) or w < 0 for w in vars(self).values()):
            raise ValueError("stress weights must be finite and nonnegative")


def stress(server: Server, weights: Weights = Weights()) -> float:
    """Weighted sum of unitless inputs. The first three reach 0.5 at
    30 degrees above ambient, 100 load units, and 4 hard jobs respectively.
    Missing battery telemetry contributes zero.
    """
    heat = max(0.0, server.temp - AMBIENT_TEMP)
    battery_deficit = 0.0
    if server.battery is not None:
        battery_deficit = 1 - min(100.0, max(0.0, server.battery)) / 100
    severity = {"Healthy": 0.0, "Warning": 0.5, "Critical": 1.0}
    return (
        weights.temperature * heat / (heat + 30)
        + weights.load * server.load / (server.load + 100)
        + weights.hard_exposure * server.hard_exposure / (server.hard_exposure + 4)
        + weights.battery * battery_deficit
        + weights.health * severity[server.health]
    )


class Scheduler(ABC):
    def __init__(self, servers: Sequence[Server]) -> None:
        self.servers = tuple(servers)
        if not self.servers or len({s.id for s in self.servers}) != len(self.servers):
            raise ValueError("provide a nonempty fleet with unique server IDs")

    @abstractmethod
    def _choose(self, task: Task) -> Server:
        """Select the destination using the current fleet state."""

    def assign(self, task: Task) -> Server:
        server = self._choose(task)
        server.assign(task)
        return server

    def end_round(self) -> None:
        """Call once after all servers tick. Baselines leave the load in place."""


class NoRotation(Scheduler):
    """Fixed placement on the first server."""

    def _choose(self, task: Task) -> Server:
        return self.servers[0]


class RoundRobin(Scheduler):
    def __init__(self, servers: Sequence[Server]) -> None:
        super().__init__(servers)
        self._next = 0

    def _choose(self, task: Task) -> Server:
        destination = self.servers[self._next]
        self._next = (self._next + 1) % len(self.servers)
        return destination


class LeastLoaded(Scheduler):
    def _choose(self, task: Task) -> Server:
        return min(self.servers, key=attrgetter("load"))


class ThermalAware(Scheduler):
    def _choose(self, task: Task) -> Server:
        return min(self.servers, key=attrgetter("temp"))


class Penguin(Scheduler):
    def __init__(
        self, servers: Sequence[Server], weights: Weights = Weights(),
        rotation_interval: int = 3, hot_threshold: float = 55.0,
    ) -> None:
        super().__init__(servers)
        if not isinstance(rotation_interval, int) or rotation_interval < 1:
            raise ValueError("rotation_interval must be a positive integer")
        self.weights = weights
        self.rotation_interval = rotation_interval
        self.hot_threshold = hot_threshold
        self._round = 0

    def _choose(self, task: Task) -> Server:
        candidates = self.servers
        if task.kind == "hard":
            hottest = max(s.temp for s in candidates)
            candidates = tuple(s for s in candidates if s.temp < hottest) or candidates
        return min(candidates, key=lambda s: stress(s, self.weights))

    def end_round(self) -> None:
        self._round += 1
        if self._round % self.rotation_interval == 0:
            self._rotate()

    def _proposals(self):
        # Plan from one snapshot so incoming work cannot move twice in a wave.
        scores = [stress(s, self.weights) for s in self.servers]
        size = len(self.servers)
        for i, server in enumerate(self.servers):
            if server.temp <= self.hot_threshold or server.load == 0:
                continue
            neighbours = ((i - 1) % size, (i + 1) % size)
            target = min(neighbours, key=scores.__getitem__)
            if scores[target] < scores[i]:
                amount = max(1, server.load // 2)
                yield i, target, amount

    def _rotate(self) -> None:
        changes = [0] * len(self.servers)
        for i, target, amount in self._proposals():
            changes[i] -= amount
            changes[target] += amount
        for server, change in zip(self.servers, changes):
            server.load += change


class GuardedPenguin(Penguin):
    """Require each accepted edge to remain strictly downhill in predicted heat."""

    def end_round(self, expiring: Sequence[int] | None = None) -> None:
        self._round += 1
        if self._round % self.rotation_interval:
            return
        due = expiring if expiring is not None else [0] * len(self.servers)
        loads = [s.load - n for s, n in zip(self.servers, due, strict=True)]
        accepted = []
        for i, j, amount in self._proposals():
            # Transfers take oldest work first. Only the surviving units heat
            # on the next tick. Future arrivals are unknown at this point.
            live = max(0, amount - due[i])
            loads[i] -= live
            loads[j] += live
            predicted = []
            for server, load in zip(self.servers, loads):
                shadow = copy(server)
                shadow.load = load
                shadow.tick()
                predicted.append(shadow.temp)
            if predicted[j] < predicted[i] and all(
                predicted[b] < predicted[a] for a, b, _ in accepted
            ):
                accepted.append((i, j, amount))
            else:
                loads[i] += live
                loads[j] -= live
        for i, j, amount in accepted:
            self.servers[i].load -= amount
            self.servers[j].load += amount
