"""Reproduce round 3c with python -m backend.sim.round3c."""
import csv
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from itertools import product
from statistics import fmean, stdev

from .experiment import HEADLINES, RESULTS_DIR, run_policy
from .round3b import RUNS, ROUNDS, conditions, contrast
from .scheduler import GuardedPenguin, Penguin, RoundRobin, ThermalAware, Weights
from .tasks import TaskGenerator

OUTPUT = RESULTS_DIR / "round3c"
CELLS = [(5, 1, 0.3), (5, 2, 0.2), (6, 1, 0.5), (4, 2, 0.3)]
WEIGHTS = (0, 0.25, 0.5, 1, 2)
PERIODS = (2, 3, 5)
ABLATIONS = ("Full", "WaveOff", "ExposureOff", "BothOff", "Guarded")
REFERENCES = ("ThermalAware", "RoundRobin")


def configuration(w, t):
    if t == 3 and w in (0, 1):
        return "Full" if w == 1 else "ExposureOff"
    return f"w{w:g}_T{t}"


SWEEP = {configuration(w, t): (w, t) for w, t in product(WEIGHTS, PERIODS)}
POLICIES = {
    **{name: partial(Penguin, weights=Weights(hard_exposure=w), rotation_interval=t)
       for name, (w, t) in SWEEP.items()},
    "WaveOff": partial(Penguin, rotation_interval=ROUNDS + 1),
    "BothOff": partial(Penguin, weights=Weights(hard_exposure=0), rotation_interval=ROUNDS + 1),
    "Guarded": GuardedPenguin, "ThermalAware": ThermalAware, "RoundRobin": RoundRobin,
}


def simulate(cell):
    _, lifetime, arrivals, probability = cell
    samples = {name: [] for name in POLICIES}
    for seed in range(RUNS):
        generator = TaskGenerator(seed, probability, arrivals)
        stream = [generator.generate_round() for _ in range(ROUNDS)]
        for name, factory in POLICIES.items():
            samples[name].append(run_policy(factory, stream, task_lifetime=lifetime))
    return cell, samples


def on_front(row, sweep, y, direction):
    x = "max_peak_temp_c"
    return not any(other[x] <= row[x] and direction * other[y] <= direction * row[y]
                   and (other[x] < row[x] or direction * other[y] < direction * row[y])
                   for other in sweep)


def write(name, rows):
    if rows:
        with (OUTPUT / name).open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)


def main():
    status, summary, pairs = [], [], []
    counts = {}
    with ProcessPoolExecutor(max_workers=4) as pool:
        for cell, samples in pool.map(simulate, [("lifetime", *args) for args in CELLS]):
            means = {name: fmean(r["mean_temperature_c"] for r in runs) for name, runs in samples.items()}
            failed = [name for name, temp in means.items() if temp > 90]
            status.append(dict(**conditions(cell), status="skipped" if failed else "valid",
                               saturated_policies=",".join(failed), **means))
            if failed:
                continue
            local = []
            for name, runs in samples.items():
                w, t = SWEEP.get(name, (None, None))
                row = dict(**conditions(cell), policy=name, sweep=name in SWEEP, w3=w, T=t)
                for metric in runs[0]:
                    values = [run[metric] for run in runs]
                    row[metric], row[metric + "_sd"] = fmean(values), stdev(values)
                local.append(row)
            sweep = [r for r in local if r["sweep"]]
            for row in local:
                for metric, direction in (("hard_exposure_fairness", -1), ("overheating_events", 1)):
                    row["front_" + metric] = on_front(row, sweep, metric, direction) if row["sweep"] else None
            summary.extend(local)
            for name in samples:
                if name in REFERENCES:
                    continue
                refs = (*REFERENCES, *(ABLATIONS if name in ABLATIONS else ("Full",)))
                for ref in refs:
                    if name == ref:
                        continue
                    for row in contrast(cell, name, ref, samples[name], samples[ref], HEADLINES):
                        metric = row["metric"]
                        direction = 1 if metric == "hard_exposure_fairness" else -1
                        mean = row["paired_mean"] * direction
                        outcome = ("win" if mean > 0 else "loss") if row["excludes_zero"] else "unresolved"
                        seed_deltas = [(a[metric] - b[metric]) * direction
                                       for a,b in zip(samples[name],samples[ref],strict=True)]
                        row.update(outcome=outcome, seed_wins=sum(d > 0 for d in seed_deltas),
                                   seed_ties=seed_deltas.count(0), seed_losses=sum(d < 0 for d in seed_deltas))
                        pairs.append(row)
                        counts.setdefault((name, ref, metric), Counter())[outcome] += 1
    OUTPUT.mkdir(exist_ok=True, parents=True)
    write("cells.csv", status)
    write("summary.csv", summary)
    write("paired.csv", pairs)
    write("outcomes.csv", [dict(policy=n, reference=r, metric=m, wins=c["win"],
                                unresolved=c["unresolved"], losses=c["loss"])
                           for (n, r, m), c in counts.items()])
    print(f"{len(summary)} policy-cell results, {len(pairs)} paired intervals")


if __name__ == "__main__":
    main()
