"""Present archived CLI results and replay the preregistered protocol off the event loop."""
import asyncio
import csv
import json
from pathlib import Path
from statistics import fmean
from tempfile import NamedTemporaryFile
from uuid import uuid4

from backend.sim.round3d import OUTPUT, simulate

METRICS = {"max_peak": "max_peak_temp_c", "overheating_events": "overheating_events",
           "degree_rounds_above_65": "degree_rounds_above_65", "spread": "mean_spread_c",
           "jain": "hard_exposure_fairness"}
CAVEATS = [
    "Lower peak and time above threshold, but more brief threshold crossings in heavy load. Simulated, Phase I, held-out seeds 1000-1199.",
    "Toy simulator. These outcomes depend on the fixed heat and cooling constants and workload model.",
    "Round 3d used held-out seeds 1000-1199 for 100 rounds in each preregistered lifetime cell.",
]


def result(rows, cells):
    skipped = [cell for cell in cells if cell["saturated"]]
    return dict(metrics=list(METRICS), caveats=CAVEATS, recommended_policy="GuardedZeroT2", saturated=bool(skipped),
                skipped_cells=skipped, cells=cells, results=rows)


def cell_info(group, d, arrivals, probability):
    return dict(group=group, D=int(d), arrivals=int(arrivals), hard_probability=float(probability))


def export_archive(directory=OUTPUT):
    """One-time conversion of the existing Round 3d CSVs, without simulation."""
    def read(name):
        with (directory / name).open(newline="", encoding="utf-8") as file:
            return list(csv.DictReader(file))
    rows, cells = [], []
    for r in read("summary.csv"):
        rows.append(dict(**cell_info(r["group"], r["D"], r["arrivals"], r["hard_probability"]),
                         policy=r["policy"], **{name:float(r[key]) for name,key in METRICS.items()}))
    for r in read("cells.csv"):
        cells.append(dict(**cell_info(r["group"], r["D"], r["arrivals"], r["hard_probability"]),
                          saturated=r["status"] == "skipped", saturated_policies=r["saturated"].split(",") if r["saturated"] else []))
    publish(directory, result(rows, cells))


def publish(directory, payload):
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, delete=False) as file:
        json.dump(payload, file, indent=2, allow_nan=False)
    Path(file.name).replace(directory / "summary.json")


def run_cell(job):
    group, cell, samples = simulate(job)
    info = cell_info(group, *cell)
    failed = [name for name, rows in samples.items() if fmean(r["mean_temperature_c"] for r in rows) > 90]
    rows = [] if failed else [
        dict(**info, policy=name, **{metric:fmean(r[k] for r in runs) for metric,k in METRICS.items()})
        for name, runs in samples.items()
    ]
    return dict(**info, saturated=bool(failed), saturated_policies=failed), rows


class Jobs:
    def __init__(self, directory):
        self.directory = directory
        self.records = {}
        self.worker = None

    def start(self):
        plan = json.loads((self.directory / "preregistered.json").read_text())
        jobs = [(group, cell, plan) for group, cells in plan["cells_D_arrivals_probability"].items() for cell in cells]
        job_id = uuid4().hex
        record = dict(job_id=job_id, status="queued", completed_cells=0, total_cells=len(jobs),
                      progress=0.0, saturated=False, skipped_cells=[], results=None, error=None)
        self.records[job_id] = record
        self.worker = asyncio.create_task(self.run(record, jobs))
        return record.copy()

    async def run(self, record, jobs):
        cells, rows = [], []
        record["status"] = "running"
        try:
            for job in jobs:
                cell, values = await asyncio.to_thread(run_cell, job)
                cells.append(cell)
                rows.extend(values)
                if cell["saturated"]:
                    record["saturated"] = True
                    record["skipped_cells"].append(cell)
                record.update(completed_cells=len(cells), progress=len(cells)/len(jobs))
            payload = result(rows, cells)
            publish(self.directory, payload)
            record.update(status="completed", results=payload)
        except Exception as exc:
            record.update(status="failed", error=str(exc))


if __name__ == "__main__":
    export_archive()
