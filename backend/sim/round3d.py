"""Run held-out lifetime evaluation from results/round3d/preregistered.json."""
import csv
import json
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from statistics import fmean

from .experiment import RESULTS_DIR, run_policy
from .round3b import contrast
from .scheduler import GuardedPenguin, Penguin, RoundRobin, ThermalAware, Weights
from .tasks import TaskGenerator

OUTPUT = RESULTS_DIR / "round3d"


def simulate(job):
    group, cell, plan = job
    lifetime, arrivals, probability = cell
    settings = plan["candidates"] | plan["sensitivity_only"]
    policies = {
        name: partial(GuardedPenguin if s["guard"] else Penguin, weights=Weights(hard_exposure=s["w3"]),
                      rotation_interval=s["T"] or plan["rounds"] + 1)
        for name, s in settings.items()
    }
    references = {"ThermalAware": ThermalAware, "RoundRobin": RoundRobin}
    policies.update({name: references[name] for name in plan["references"]})
    samples = {name: [] for name in policies}
    for seed in range(plan["first_seed"], plan["last_seed"] + 1):
        generator = TaskGenerator(seed, probability, arrivals)
        tasks = [generator.generate_round() for _ in range(plan["rounds"])]
        for name, factory in policies.items():
            samples[name].append(run_policy(factory, tasks, task_lifetime=lifetime, log_guard=True))
    return group, cell, samples


def save(name, rows):
    if rows:
        with (OUTPUT / name).open("w", newline="", encoding="utf-8") as file:
            writer = csv.DictWriter(file, rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)


def main():
    plan = json.loads((OUTPUT / "preregistered.json").read_text())
    jobs = [(group, cell, plan) for group, cells in plan["cells_D_arrivals_probability"].items() for cell in cells]
    runs, status, summaries, paired, guards = [], [], [], [], []
    counts = {}
    metrics = plan["metrics"]
    candidates = list(plan["candidates"])
    with ProcessPoolExecutor(max_workers=8) as pool:
        for group, cell, samples in pool.map(simulate, jobs):
            info = dict(group=group, D=cell[0], arrivals=cell[1], hard_probability=cell[2])
            means = {n: fmean(r["mean_temperature_c"] for r in rs) for n, rs in samples.items()}
            failed = [n for n, t in means.items() if t > 90]
            status.append(dict(**info, status="skipped" if failed else "valid", saturated=",".join(failed), **means))
            for name, rows in samples.items():
                for seed, r in enumerate(rows, plan["first_seed"]):
                    if "guard_blocked" in r:
                        guards.append(dict(**info, policy=name, seed=seed,
                                           proposed=r["guard_proposals"], accepted=r["guard_accepted"],
                                           blocked=r["guard_blocked"]))
                    runs.append(dict(**info, policy=name, seed=seed, **{m:r[m] for m in metrics}))
            if failed:
                continue
            for name, rows in samples.items():
                summaries.append(dict(**info, policy=name, **{m:fmean(r[m] for r in rows) for m in metrics}))
                if name in plan["references"]:
                    continue
                for ref in [*plan["references"], *candidates]:
                    if name == ref:
                        continue
                    for r in contrast(("lifetime", *cell), name, ref, rows, samples[ref], metrics):
                        m = r["metric"]
                        direction = 1 if m == "hard_exposure_fairness" else -1
                        outcome = ("win" if direction * r["paired_mean"] > 0 else "loss") if r["excludes_zero"] else "tie"
                        diffs = [direction*(a[m]-b[m]) for a,b in zip(rows,samples[ref],strict=True)]
                        paired.append(dict(**info, policy=name, reference=ref, metric=m,
                                           **{k:r[k] for k in ("paired_mean","ci_low","ci_high","excludes_zero")},
                                           outcome=outcome, seed_wins=sum(d>0 for d in diffs),
                                           seed_ties=diffs.count(0), seed_losses=sum(d<0 for d in diffs)))
                        counts.setdefault((group,name,ref,m), Counter())[outcome] += 1
    save("cells.csv", status)
    save("runs.csv", runs)
    save("guard_transfers.csv", guards)
    save("summary.csv", summaries)
    save("paired.csv", paired)
    save("outcomes.csv", [dict(group=g,policy=n,reference=ref,metric=m,
                              wins=c["win"],ties=c["tie"],losses=c["loss"])
                          for (g,n,ref,m),c in counts.items()])
    if summaries:
        ranking = []
        for name in candidates:
            rows = [r for r in summaries if r["policy"] == name]
            ranking.append(dict(policy=name, **{m:fmean(r[m] for r in rows) for m in metrics}))
        ranking.sort(key=lambda r:(r["degree_rounds_above_65"],r["max_peak_temp_c"],-r["hard_exposure_fairness"]))
        save("demo_ranking.csv", ranking)
        print("Demo candidate:", ranking[0])
    print("Skipped:", [r for r in status if r["status"] == "skipped"])


if __name__ == "__main__":
    main()
