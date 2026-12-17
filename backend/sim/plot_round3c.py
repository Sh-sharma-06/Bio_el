"""Render the two round 3c figures from the exported policy means."""
import csv

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D

from .round3c import CELLS, OUTPUT, WEIGHTS

COLORS = dict(zip(WEIGHTS, ("#225ea8", "#009e73", "#9363aa", "#ca6419", "#bd2454")))
MARKERS = {2: "o", 3: "^", 5: "s"}


def draw(rows, metric, ylabel, title, filename):
    fig, axes = plt.subplots(2, 2, figsize=(11.5, 9))
    for ax, (d, n, p) in zip(axes.flat, CELLS):
        cell = [r for r in rows if (int(r["interval"]), int(r["arrivals"]), float(r["hard_probability"])) == (d, n, p)]
        ax.set_title(f"D = {d}    |    {n} arrival{'s' if n != 1 else ''}/round    |    {p:.0%} hard", loc="left", fontsize=11)
        if not cell:
            ax.text(0.5, 0.5, "Skipped: saturated", ha="center", transform=ax.transAxes)
            continue
        front = sorted((float(r["max_peak_temp_c"]), float(r[metric])) for r in cell if r["front_"+metric] == "True")
        ax.plot(*zip(*front), linestyle="--", linewidth=1.2, color="#68747c", zorder=1)
        for r in cell:
            if r["sweep"] == "True":
                color, marker = COLORS[float(r["w3"])], MARKERS[int(r["T"])]
            elif r["policy"] in ("ThermalAware", "RoundRobin"):
                color, marker = "#19252f", ("*" if r["policy"] == "ThermalAware" else "X")
            else:
                continue
            ax.scatter(float(r["max_peak_temp_c"]), float(r[metric]), c=color, marker=marker,
                       s=115 if marker in ("*","X") else 65, edgecolors="white", linewidths=0.6, zorder=2)
        ax.set_xlabel("Mean maximum temperature (\N{DEGREE SIGN}C)")
        ax.set_ylabel(ylabel)
        ax.grid(alpha=.19)
        ax.set_axisbelow(True)
        ax.spines[["top","right"]].set_visible(False)
    handles = [Line2D([], [], color=c, marker="o", linestyle="", label=f"w3 = {w}") for w,c in COLORS.items()]
    handles += [Line2D([], [], color="#334452", marker=m, linestyle="", label=f"T = {t}") for t,m in MARKERS.items()]
    handles += [Line2D([], [], color="#19252f", marker=m, linestyle="", label=n) for m,n in (("*","ThermalAware"),("X","RoundRobin"))]
    handles.append(Line2D([], [], color="#68747c", ls="--", label="Penguin frontier"))
    fig.suptitle(title, fontsize=18, y=.975)
    fig.legend(handles=handles, loc="lower center", ncol=6, frameon=False, fontsize=10)
    fig.subplots_adjust(left=.09, right=.98, bottom=.15, top=.89, hspace=.42, wspace=.26)
    fig.savefig(OUTPUT / filename, dpi=150)
    plt.close(fig)


if __name__ == "__main__":
    with (OUTPUT / "summary.csv").open() as f:
        rows = list(csv.DictReader(f))
    draw(rows, "hard_exposure_fairness", "Mean Jain fairness (higher is better)",
         "Peak temperature versus hard-job fairness", "peak_fairness.png")
    draw(rows, "overheating_events", "Mean overheating server-rounds (lower is better)",
         "Peak temperature versus overheating events", "peak_overheating.png")
