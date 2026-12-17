import csv
import json

import pytest

from backend.sim.experiment import compare, export_results, run_experiment, run_policy
from backend.sim.scheduler import NoRotation, Penguin
from backend.sim.metrics import RunMetrics, jains_index
from backend.sim.server import Server
from backend.sim.tasks import Task


def test_round_metrics_include_threshold_and_peaks_from_different_rounds():
    a, b = Server(1), Server(2)
    metrics = RunMetrics([a, b])
    a.temp, b.temp = 66, 65
    a.assign(Task("hard"))
    metrics.record_round()
    a.temp, b.temp = 60, 70
    metrics.record_round()
    assert metrics.summary() == {
        "max_peak_temp_c": 70, "mean_temperature_c": 65.25,
        "degree_rounds_above_65": 6,
        "average_peak_temp_c": 68, "mean_spread_c": 5.5, "overheating_events": 3,
        "hard_exposure_fairness": 0.5, "server_1_peak_c": 66, "server_2_peak_c": 70,
    }
    assert jains_index([0, 0]) == 1


def test_paired_runs_average_individual_seeds_and_export(tmp_path):
    table = run_experiment(2, 12, seed=7)
    individual = [run_experiment(1, 12, seed=i) for i in (7, 8)]
    assert len(table) == 5
    for policy, metrics in table.items():
        for key, value in metrics.items():
            assert value == pytest.approx(sum(run[policy][key] for run in individual) / 2)
    export_results(table, tmp_path)
    records = json.loads((tmp_path / "summary.json").read_text())
    with (tmp_path / "summary.csv").open(newline="") as source:
        csv_rows = list(csv.DictReader(source))
    assert len(records) == len(csv_rows) == len(table)
    for record, csv_row in zip(records, csv_rows):
        policy = record.pop("scheduler")
        assert csv_row.pop("scheduler") == policy
        assert record == table[policy] == {k: float(v) for k, v in csv_row.items()}


def test_clearing_after_tick_and_distinct_lifetime_mode():
    workload = [[Task("hard")], [Task("easy")], [], []]
    for lifetime, loads in [(None, [25, 0, 0, 0]), (2, [25, 5, 0, 0])]:
        trace = []
        run_policy(NoRotation, workload, clear_every=2, task_lifetime=lifetime, trace=trace)
        assert [r["remaining_load"][0] for r in trace] == loads
        assert trace[1]["temperatures"][0] == pytest.approx(45.25)


def test_migrated_units_expire_on_original_schedule():
    workload = [[Task("hard")] for _ in range(15)] + [[] for _ in range(8)]
    trace = []
    run_policy(Penguin, workload, task_lifetime=8, trace=trace)
    assert any(r["transfers"] for r in trace)
    for i, row in enumerate(trace):
        assert sum(row["remaining_load"]) == 25 * sum(len(x) for x in workload[max(0, i-6):i+1])
        assert min(row["remaining_load"]) >= 0


def test_reject_saturated_comparison():
    with pytest.raises(ValueError, match="SATURATED - comparison invalid"):
        compare(runs=1, rounds=100, clear_every=100)
