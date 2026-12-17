"""Run metrics sampled once per completed round."""

from collections.abc import Sequence
from statistics import fmean

from .server import Server


def jains_index(exposures: Sequence[int]) -> float:
    """Count zero exposure on every server as perfectly equal exposure."""
    if not exposures:
        raise ValueError("at least one server is required")
    squares = sum(x * x for x in exposures)
    return sum(exposures) ** 2 / (len(exposures) * squares) if squares else 1.0


class RunMetrics:
    def __init__(self, servers: Sequence[Server]) -> None:
        self.servers = tuple(servers)
        self.peaks = {s.id: s.temp for s in servers}
        self.rounds = 0
        self.total_spread = 0.0
        self.total_temperature = 0.0
        self.overheating_events = 0
        self.degree_rounds_above_65 = 0.0

    def record_round(self) -> None:
        temperatures = [s.temp for s in self.servers]
        self.total_spread += max(temperatures) - min(temperatures)
        self.total_temperature += sum(temperatures)
        self.overheating_events += sum(t >= 65 for t in temperatures)
        self.degree_rounds_above_65 += sum(t - 65 for t in temperatures if t > 65)
        for server in self.servers:
            self.peaks[server.id] = max(self.peaks[server.id], server.temp)
        self.rounds += 1

    def summary(self) -> dict[str, float]:
        if not self.rounds:
            raise ValueError("record at least one round")
        return {
            "max_peak_temp_c": max(self.peaks.values()),
            "mean_temperature_c": self.total_temperature / (self.rounds * len(self.servers)),
            "average_peak_temp_c": fmean(self.peaks.values()),
            "mean_spread_c": self.total_spread / self.rounds,
            "overheating_events": self.overheating_events,
            "degree_rounds_above_65": self.degree_rounds_above_65,
            "hard_exposure_fairness": jains_index([s.hard_exposure for s in self.servers]),
            **{f"server_{i}_peak_c": peak for i, peak in self.peaks.items()},
        }
