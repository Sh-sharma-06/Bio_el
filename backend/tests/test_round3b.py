from functools import partial

import pytest

from backend.sim.experiment import run_policy
from backend.sim.scheduler import Penguin
from backend.sim.tasks import TaskGenerator


@pytest.mark.parametrize("lifetime,k,seed", [(None, 5, 4), (8, 5, 2), (None, 6, 2)])
def test_single_transfer_matches_independent_wave_off_replay(lifetime, k, seed):
    rng = TaskGenerator(seed, 0.5, 2)
    workload = [rng.generate_round() for _ in range(7)]
    observed, omitted = [], []
    counts = run_policy(Penguin, workload, k, lifetime, observed, measure_transfers=True)
    run_policy(partial(Penguin, rotation_interval=8), workload, k, lifetime, omitted)
    assert len(observed[5]["transfers"]) == counts["transfers"] == counts["evaluated"] == 1
    actual = max(observed[6]["temperatures"])
    alternate = max(omitted[6]["temperatures"])
    assert counts["lowered"] == int(actual < alternate)
    assert counts["raised"] == int(actual > alternate)
    assert counts["changed"] == int(actual != alternate)
