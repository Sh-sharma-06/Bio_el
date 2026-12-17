"""Compare schedulers on paired seeds with periodic clearing or finite task lifetimes."""

import argparse
import csv
import json
from collections import Counter
from collections.abc import Sequence
from copy import copy
from dataclasses import dataclass
from pathlib import Path
from statistics import fmean, stdev

from .metrics import RunMetrics
from .scheduler import GuardedPenguin, LeastLoaded, NoRotation, Penguin, RoundRobin, Scheduler, ThermalAware, stress
from .server import Server
from .tasks import Task, TaskGenerator


POLICIES = (NoRotation, RoundRobin, LeastLoaded, ThermalAware, Penguin)
RESULTS_DIR = Path(__file__).resolve().parents[2] / "results"
Table = dict[str, dict[str, float]]
HEADLINES = ("max_peak_temp_c", "overheating_events", "mean_spread_c", "hard_exposure_fairness")


def rotation_transfers(servers, before, scores):
    """Recover gross transfers from observed net changes and the ring routing rule.

    Every edge points downhill in stress. Visiting in descending stress order
    resolves incoming work before inferring how much each server sent.
    """
    incoming = [0] * len(servers)
    moves = []
    for i in sorted(range(len(servers)), key=scores.__getitem__, reverse=True):
        amount = before[i] + incoming[i] - servers[i].load
        if amount == 0:
            continue
        left, right = (i - 1) % len(servers), (i + 1) % len(servers)
        target = min((left, right), key=scores.__getitem__)
        if not 0 < amount <= before[i] or scores[target] >= scores[i]:
            raise RuntimeError("rotation loads do not match downhill ring transfers")
        incoming[target] += amount
        moves.append((i, target, amount))
    return moves


def advance_lifetimes(servers, cohorts, moves, current_round):
    """Move oldest work first, preserving expiration dates across a wave."""
    incoming = [Counter() for _ in servers]
    for source, target, amount in moves:
        for expiry in sorted(cohorts[source]):
            taken = min(amount, cohorts[source][expiry])
            cohorts[source][expiry] -= taken
            incoming[target][expiry] += taken
            amount -= taken
            if amount == 0:
                break
        if amount:
            raise RuntimeError("rotation moved more work than available")
    for server, cohort, received in zip(servers, cohorts, incoming):
        cohort.update(received)
        server.load -= cohort.pop(current_round, 0)
        if server.load != cohort.total():
            raise RuntimeError("task lifetimes disagree with server load")


def run_policy(policy: type[Scheduler], workload: Sequence[Sequence[Task]],
               clear_every=5, task_lifetime=None, trace=None, measure_transfers=False,
               log_guard=False, server_count=5) -> dict[str, float]:
    if clear_every < 1 or (task_lifetime is not None and task_lifetime < 1):
        raise ValueError("clearing interval and lifetime must be positive")
    servers = [Server(i) for i in range(1, server_count + 1)]
    scheduler = policy(servers)
    metrics = RunMetrics(servers)
    cohorts = [Counter() for _ in servers]
    transfer_count = evaluated = lowered = raised = 0
    without_transfer = []
    guarded = log_guard and isinstance(scheduler, GuardedPenguin)
    proposals = 0
    for r, arrivals in enumerate(workload, 1):
        assignments = []
        for task in arrivals:
            if trace is not None:
                scores = [stress(s) for s in servers]
            target = scheduler.assign(task)
            if task_lifetime is not None:
                cohorts[target.id - 1][r + task_lifetime - 1] += task.load
            if trace is not None:
                assignments.append(dict(kind=task.kind, server=target.id, stress_before=scores))
        for server in servers:
            server.tick()
        if without_transfer:
            peak = max(s.temp for s in servers)
            lowered += sum(peak < alternate - 1e-9 for alternate in without_transfer)
            raised += sum(peak > alternate + 1e-9 for alternate in without_transfer)
            without_transfer.clear()
        observe = (isinstance(scheduler, Penguin) and r % scheduler.rotation_interval == 0
                   and (task_lifetime is not None or trace is not None or measure_transfers or guarded))
        if observe:
            before = [s.load for s in servers]
            scores = [stress(s, scheduler.weights) for s in servers]
            if guarded:
                proposals += sum(1 for _ in scheduler._proposals())
        if isinstance(scheduler, GuardedPenguin) and task_lifetime is not None:
            scheduler.end_round(expiring=[cohort[r] for cohort in cohorts])
        else:
            scheduler.end_round()
        moves = rotation_transfers(servers, before, scores) if observe else []
        transfer_count += len(moves)
        # Each source sends at most once, oldest work first. Expiry or a
        # batch clear can erase some or all of this move before the next tick.
        surviving_moves = []
        if measure_transfers and r < len(workload):
            evaluated += len(moves)
            for i, j, amount in moves:
                if task_lifetime is not None:
                    amount -= min(amount, cohorts[i][r])
                elif r % clear_every == 0:
                    amount = 0
                if amount:
                    surviving_moves.append((i, j, amount))
        metrics.record_round()
        if task_lifetime is not None:
            advance_lifetimes(servers, cohorts, moves, r)
        elif r % clear_every == 0:
            for server in servers:
                server.clear_load()
        for i, j, amount in surviving_moves:
            alternate = [copy(server) for server in servers]
            alternate[i].load += amount
            alternate[j].load -= amount
            placement = policy(alternate)
            for task in workload[r]:
                placement.assign(task)
            for server in alternate:
                server.tick()
            without_transfer.append(max(server.temp for server in alternate))
        if trace is not None:
            # Project the following tick without new arrivals, after any clearing.
            projections = [copy(s) for s in servers]
            for server in projections:
                server.tick()
            trace.append(dict(
                round=r, assignments=assignments,
                temperatures=[s.temp for s in servers], remaining_load=[s.load for s in servers],
                projected_without_arrivals=[s.temp for s in projections],
                transfers=[dict(source=servers[i].id, target=servers[j].id, units=n,
                                target_hotter_now=servers[j].temp > servers[i].temp,
                                target_hotter_next_tick=projections[j].temp > projections[i].temp)
                           for i, j, n in moves],
            ))
    result = metrics.summary()
    if guarded:
        result.update(guard_proposals=proposals, guard_accepted=transfer_count,
                      guard_blocked=proposals - transfer_count)
    if measure_transfers:
        result.update(transfers=transfer_count, evaluated=evaluated,
                      changed=lowered + raised, lowered=lowered, raised=raised)
    return result


@dataclass
class Comparison:
    means: Table
    stds: Table
    paired_means: Table
    paired_stds: Table


def aggregate(samples):
    means, stds = {}, {}
    for name, rows in samples.items():
        means[name], stds[name] = {}, {}
        for key in rows[0]:
            values = [row[key] for row in rows]
            means[name][key] = fmean(values)
            stds[name][key] = stdev(values) if len(values) > 1 else 0.0
    return means, stds


def compare(runs=200, rounds=100, seed=0, clear_every=5, task_lifetime=None, trace=None):
    if runs < 1 or rounds < 1:
        raise ValueError("runs and rounds must be positive")
    samples = {policy.__name__: [] for policy in POLICIES}
    for run in range(runs):
        generator = TaskGenerator(seed=seed + run)
        workload = [generator.generate_round() for _ in range(rounds)]
        for policy in POLICIES:
            log = trace if policy is Penguin and run == 0 else None
            samples[policy.__name__].append(run_policy(policy, workload, clear_every, task_lifetime, log))
    means, stds = aggregate(samples)
    for name, metrics in means.items():
        if metrics["mean_temperature_c"] > 90:
            raise ValueError(f"SATURATED - comparison invalid ({name} mean {metrics['mean_temperature_c']:.4f} C)")
    differences = {
        name: [{k: p[k] - b[k] for k in p} for p, b in zip(samples["Penguin"], rows)]
        for name, rows in samples.items() if name != "Penguin"
    }
    return Comparison(means, stds, *aggregate(differences))


def run_experiment(runs=200, rounds=100, seed=0, clear_every=5, task_lifetime=None) -> Table:
    return compare(runs, rounds, seed, clear_every, task_lifetime).means


def export_results(table: Table, directory: Path = RESULTS_DIR, *, metadata=None) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    rows = [{"scheduler": name, **(metadata or {}), **metrics} for name, metrics in table.items()]
    with (directory / "summary.csv").open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    (directory / "summary.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=200)
    parser.add_argument("--rounds", type=int, default=100)
    parser.add_argument("--seed", type=int, default=0)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--clear-every", type=int, default=5)
    mode.add_argument("--task-lifetime", type=int)
    parser.add_argument("--output-dir", type=Path, default=RESULTS_DIR)
    parser.add_argument("--trace", action="store_true", help="log Penguin rounds for the first seed")
    args = parser.parse_args()
    label = "task_lifetime" if args.task_lifetime is not None else "clear_every"
    interval = getattr(args, label)
    print(f"{label}={interval}, runs={args.runs}, rounds={args.rounds}, first seed={args.seed}")
    trace = [] if args.trace else None
    try:
        result = compare(args.runs, args.rounds, args.seed, args.clear_every, args.task_lifetime, trace)
    except ValueError as error:
        parser.exit(1, f"{error}\n")
    table = {}
    for name, metrics in result.means.items():
        row = dict(metrics)
        row.update({f"{key}_std": val for key, val in result.stds[name].items()})
        if name in result.paired_means:
            for key, val in result.paired_means[name].items():
                row[f"penguin_minus_baseline_{key}"] = val
                row[f"penguin_minus_baseline_{key}_std"] = result.paired_stds[name][key]
        table[name] = row
    export_results(table, args.output_dir, metadata=dict(mode=label, interval=interval, runs=args.runs,
                                                         rounds=args.rounds, first_seed=args.seed))
    if trace is not None:
        path = args.output_dir / f"penguin_seed_{args.seed}.json"
        path.write_text(json.dumps(dict(mode=label, interval=interval, seed=args.seed, rounds=trace), indent=2))
    for title, means, stds in [
        ("Per scheduler", result.means, result.stds),
        ("Paired Penguin minus baseline", result.paired_means, result.paired_stds),
    ]:
        print(f"\n{title} (mean +/- sample SD)")
        print("Scheduler       " + " ".join(f"{key:>23}" for key in HEADLINES))
        for name, row in means.items():
            print(f"{name:<16}" + " ".join(f"{row[k]:12.4f} +/- {stds[name][k]:6.4f}" for k in HEADLINES))
    for key in HEADLINES:
        delta = result.paired_means["RoundRobin"][key]
        better = delta > 0 if key == "hard_exposure_fairness" else delta < 0
        print(f"Penguin vs RoundRobin {key}: " + ("TIE" if delta == 0 else "WIN" if better else "LOSS"))


if __name__ == "__main__":
    main()
