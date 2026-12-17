"""Round 3b. Run from the repository root with python -m backend.sim.round3b."""
import csv
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from itertools import product
from math import sqrt
from statistics import fmean, stdev

from .experiment import HEADLINES, POLICIES, RESULTS_DIR, run_policy
from .scheduler import Penguin, Weights
from .tasks import TaskGenerator

RUNS, ROUNDS = 200, 100
OUTPUT = RESULTS_DIR / "round3b"
CONFIGS = {
    **{p.__name__: p for p in POLICIES},
    "WaveOff": partial(Penguin, rotation_interval=ROUNDS + 1),
    "ExposureOff": partial(Penguin, weights=Weights(hard_exposure=0)),
    "BothOff": partial(Penguin, rotation_interval=ROUNDS + 1, weights=Weights(hard_exposure=0)),
}
ROTATION = ("transfers", "evaluated", "changed", "lowered", "raised")
# Two-sided Student t critical value for the 199 degrees of freedom in this design.
T95 = 1.971956544


def simulate(cell):
    mode, interval, arrivals, probability = cell
    samples = {name: [] for name in CONFIGS}
    for seed in range(RUNS):
        rng = TaskGenerator(seed, probability, arrivals)
        workload = [rng.generate_round() for _ in range(ROUNDS)]
        for name, policy in CONFIGS.items():
            result = run_policy(policy, workload, clear_every=interval,
                                task_lifetime=interval if mode == "lifetime" else None,
                                measure_transfers=True)
            samples[name].append(result)
    return cell, samples


def conditions(cell):
    return dict(zip(("mode", "interval", "arrivals", "hard_probability"), cell))


def contrast(cell, name, reference, left, right, metrics):
    rows = []
    for metric in metrics:
        deltas = [a[metric] - b[metric] for a, b in zip(left, right, strict=True)]
        mean = fmean(deltas)
        se = stdev(deltas) / sqrt(len(deltas))
        lo, hi = mean - T95 * se, mean + T95 * se
        rows.append(dict(**conditions(cell), policy=name, reference=reference, metric=metric,
                         paired_mean=mean, se=se, ci_low=lo, ci_high=hi, excludes_zero=lo > 0 or hi < 0))
    return rows


def save(name, rows):
    with (OUTPUT / name).open("w", newline="", encoding="utf-8") as out:
        writer = csv.DictWriter(out, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


def main():
    cells = [(mode, interval, a, p)
             for mode, intervals in (("lifetime", (3, 5, 8)), ("batch", (3, 4, 5, 6, 8)))
             for interval, a, p in product(intervals, (1, 2, 3), (0.2, 0.3, 0.5))]
    valid = {}
    summary, comparisons, status, modes = [], [], [], []
    with ProcessPoolExecutor(max_workers=8) as pool:
        for cell, samples in pool.map(simulate, cells):
            temps = {name: fmean(r["mean_temperature_c"] for r in runs) for name, runs in samples.items()}
            failed = [name for name, temp in temps.items() if temp > 90]
            status.append(dict(**conditions(cell), status="skipped" if failed else "valid",
                               saturated_policies=",".join(failed), **temps))
            if failed:
                continue
            valid[cell] = samples
            for name, runs in samples.items():
                row = dict(**conditions(cell), policy=name)
                for metric in runs[0]:
                    values = [r[metric] for r in runs]
                    row[metric] = fmean(values)
                    row[metric + "_sd"] = stdev(values)
                    if metric in ROTATION:
                        row[metric + "_total"] = sum(values)
                summary.append(row)
            for name in ("Penguin", "WaveOff", "ExposureOff", "BothOff"):
                refs = ("NoRotation", "RoundRobin", "LeastLoaded", "ThermalAware") if name == "Penguin" else ("ThermalAware", "Penguin")
                for ref in refs:
                    comparisons.extend(contrast(cell, name, ref, samples[name], samples[ref], HEADLINES + ROTATION))
    for cell, samples in valid.items():
        mode, interval, a, p = cell
        other = ("batch", interval, a, p)
        if mode == "lifetime" and other in valid:
            for name in CONFIGS:
                modes.extend(contrast(cell, name, "batch/" + name, samples[name], valid[other][name], HEADLINES + ROTATION))
    OUTPUT.mkdir(parents=True, exist_ok=True)
    save("cells.csv", status)
    save("summary.csv", summary)
    save("paired.csv", comparisons)
    save("lifetime_minus_batch.csv", modes)
    print(f"{len(valid)} valid, {len(cells) - len(valid)} skipped. Outputs in {OUTPUT}")


if __name__ == "__main__":
    main()
