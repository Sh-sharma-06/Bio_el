import pytest

from backend.sim.server import AMBIENT_TEMP, Server
from backend.sim.tasks import Task, TaskGenerator


def test_hard_job_heats_more_than_easy_job():
    easy, hard = Server(1), Server(2)
    easy.assign(Task("easy"))
    hard.assign(Task("hard"))
    easy.tick()
    hard.tick()
    assert hard.temp > easy.temp > AMBIENT_TEMP
    assert (easy.load, hard.load) == (5, 25)
    assert (easy.cpu, hard.cpu) == (5, 25)
    assert (easy.hard_exposure, hard.hard_exposure) == (0, 1)


def test_idle_cooling_and_exposure_after_work_finishes():
    server = Server(1)
    server.assign(Task("hard"))
    server.tick()
    hot = server.temp
    server.clear_load()
    server.tick()
    assert AMBIENT_TEMP < server.temp < hot
    assert server.cpu == server.load == 0
    assert server.hard_exposure == 1


def test_server_three_cools_more_slowly():
    regular, weak = Server(2, temp=65), Server(3, temp=65)
    regular.tick()
    weak.tick()
    assert AMBIENT_TEMP < regular.temp < weak.temp < 65


@pytest.mark.parametrize("temp, health", [(54.9, "Healthy"), (55, "Warning"),
                                          (64.9, "Warning"), (65, "Critical")])
def test_health_thresholds(temp, health):
    assert Server(1, temp=temp).health == health


def test_seed_replays_multiple_rounds():
    first, replay = (TaskGenerator(seed=42, arrivals_per_round=8) for _ in range(2))
    rounds = [first.generate_round() for _ in range(3)]
    assert rounds == [replay.generate_round() for _ in range(3)]
    assert len(rounds[0]) == 8
    assert rounds[0] != rounds[1]


@pytest.mark.parametrize("probability, kind", [(0, "easy"), (1, "hard")])
def test_probability_endpoints(probability, kind):
    generator = TaskGenerator(seed=10, hard_probability=probability, arrivals_per_round=4)
    assert generator.generate_round() == [Task(kind)] * 4
