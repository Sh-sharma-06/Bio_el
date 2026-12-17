import pytest

from backend.sim.scheduler import (
    LeastLoaded, NoRotation, Penguin, RoundRobin, ThermalAware, Weights, stress,
)
from backend.sim.server import Server
from backend.sim.tasks import Task


def test_hard_placement_excludes_tied_hottest_even_if_they_score_lowest():
    fleet = [Server(i, temp=t) for i, t in enumerate([65, 65, 45, 40, 35], 1)]
    for server, jobs in zip(fleet[2:], [3, 1, 2]):
        for _ in range(jobs):
            server.assign(Task("hard"))
    scheduler = Penguin(fleet, Weights(temperature=0, hard_exposure=0))
    assert scheduler.assign(Task("hard")) is fleet[3]
    assert fleet[3].hard_exposure == 2
    assert scheduler.assign(Task("easy")) is fleet[0]


def test_equal_temperatures_allow_every_server_to_take_a_hard_job():
    fleet = [Server(i) for i in range(1, 6)]
    scheduler = Penguin(fleet)
    assert [scheduler.assign(Task("hard")).id for _ in fleet] == [1, 2, 3, 4, 5]


def test_wave_moves_load_only_to_lower_stress_ring_neighbour_on_schedule():
    fleet = [Server(i, temp=t) for i, t in enumerate([65, 50, 35, 35, 40], 1)]
    fleet[0].assign(Task("hard"))
    scheduler = Penguin(fleet, rotation_interval=2)
    scheduler.end_round()
    assert [s.load for s in fleet] == [25, 0, 0, 0, 0]
    scheduler.end_round()
    assert [s.load for s in fleet] == [13, 0, 0, 0, 12]
    assert [s.hard_exposure for s in fleet] == [1, 0, 0, 0, 0]


def test_wave_applies_all_transfers_from_the_same_snapshot():
    fleet = [Server(i, temp=t) for i, t in enumerate([90, 70, 35, 35, 95], 1)]
    for server in fleet[:2]:
        server.assign(Task("hard"))
    weights = Weights(load=0, hard_exposure=0)
    Penguin(fleet, weights, rotation_interval=1).end_round()
    assert [s.load for s in fleet] == [13, 25, 12, 0, 0]


def test_weighted_normalised_stress():
    server = Server(1, temp=65, battery=25)
    for _ in range(4):
        server.assign(Task("hard"))
    assert stress(server, Weights(1, 2, 3, 4, 5)) == pytest.approx(11)


@pytest.mark.parametrize("policy, expected", [
    (NoRotation, [1, 1, 1, 1]), (RoundRobin, [1, 2, 3, 1]),
    (LeastLoaded, [2, 3, 2, 3]), (ThermalAware, [3, 3, 3, 3]),
])
def test_baseline_placement_across_rounds(policy, expected):
    fleet = [Server(i, temp=t) for i, t in enumerate([80, 50, 40], 1)]
    fleet[0].assign(Task("hard"))
    scheduler = policy(fleet)
    for destination in expected:
        assert scheduler.assign(Task("easy")).id == destination
        before = [s.load for s in fleet]
        scheduler.end_round()
        assert [s.load for s in fleet] == before
