# Round 3b | Lifetime and batch clearing

Each cell used seeds 0 through 199, 100 rounds per seed and the same arrivals for all eight policies. Lifetime is the primary analysis. A task heats for D ticks, retaining its expiry when moved. Batch mode clears every server after every Kth tick. The hottest-server restriction for hard jobs applies in every Penguin variant. Wave-off disables all scheduled waves. Exposure-off sets the hard-exposure weight to zero.

Peak means the maximum temperature anywhere in one run. Spread is the time average of the within-round range. Hot events count server-rounds at or above 65 °C. Higher Jain fairness is better. Means and sample standard deviations by cell are in [summary.csv](summary.csv).

Across 22 valid lifetime cells, full Penguin cut overheating relative to round-robin in 17. Against ThermalAware it cut overheating in 12, but had a wider temperature spread in 17. At D = 5 with one arrival and 30% hard jobs, full Penguin won on all four metrics against ThermalAware. Removing exposure weighting improved all three thermal metrics in that cell and reduced hard-job fairness.

## Lifetime and batch clearing at one arrival per round and 30% hard jobs

| Interval | Mode | Penguin peak °C | Hot events | Spread °C | Jain fairness | Transfers/run | Changed next peak/run |
|---:|---|---:|---:|---:|---:|---:|---:|
| 3 | lifetime | 58.369 | 0.000 | 9.410 | 0.966 | 1.785 | 0.350 |
| 3 | batch | 53.900 | 0.000 | 7.856 | 0.972 | 0.315 | 0.000 |
| 5 | lifetime | 67.202 | 5.655 | 11.683 | 0.955 | 31.975 | 17.520 |
| 5 | batch | 60.169 | 0.005 | 10.459 | 0.962 | 4.480 | 1.670 |
| 8 | lifetime | 97.262 | 110.505 | 22.172 | 0.865 | 76.910 | 39.150 |
| 8 | batch | 66.055 | 3.250 | 11.691 | 0.949 | 23.420 | 14.100 |

Differences below subtract the reference policy or mode on each seed. Intervals are pointwise 95% paired t intervals with 199 degrees of freedom. An asterisk marks intervals excluding zero. With many comparisons, these intervals do not control the familywise error rate.

| Lifetime minus batch | Δ peak °C [95% CI] | Δ hot events | Δ spread °C | Δ Jain fairness |
|---|---|---|---|---|
| 3 | +4.470 [+4.139, +4.800] * | +0.000 [+0.000, +0.000] | +1.554 [+1.354, +1.753] * | -0.006 [-0.012, +0.001] |
| 5 | +7.033 [+6.463, +7.603] * | +5.650 [+4.514, +6.786] * | +1.224 [+0.976, +1.472] * | -0.007 [-0.014, -0.001] * |
| 8 | +31.207 [+29.158, +33.256] * | +107.255 [+102.643, +111.867] * | +10.481 [+9.342, +11.619] * | -0.085 [-0.094, -0.075] * |

## Ablation at D = 5, one arrival per round, 30% hard jobs

| Policy minus reference | Δ peak °C [95% CI] | Δ hot events | Δ spread °C | Δ Jain fairness |
|---|---|---|---|---|
| Penguin minus ThermalAware | -4.201 [-4.989, -3.414] * | -1.365 [-2.424, -0.306] * | -0.340 [-0.579, -0.101] * | +0.015 [+0.007, +0.022] * |
| WaveOff minus ThermalAware | -0.581 [-1.318, +0.157] | +2.660 [+1.917, +3.403] * | +1.014 [+0.845, +1.183] * | +0.023 [+0.017, +0.029] * |
| WaveOff minus Penguin | +3.620 [+3.126, +4.115] * | +4.025 [+2.972, +5.078] * | +1.354 [+1.173, +1.535] * | +0.008 [+0.003, +0.014] * |
| ExposureOff minus ThermalAware | -6.568 [-7.250, -5.885] * | -5.535 [-6.264, -4.806] * | -2.724 [-2.867, -2.582] * | -0.010 [-0.017, -0.003] * |
| ExposureOff minus Penguin | -2.366 [-2.834, -1.899] * | -4.170 [-5.229, -3.111] * | -2.385 [-2.607, -2.163] * | -0.025 [-0.031, -0.018] * |
| BothOff minus ThermalAware | -3.651 [-4.335, -2.967] * | -3.575 [-4.261, -2.889] * | -1.255 [-1.377, -1.132] * | -0.003 [-0.009, +0.004] |
| BothOff minus Penguin | +0.550 [+0.076, +1.025] * | -2.210 [-3.252, -1.168] * | -0.915 [-1.141, -0.689] * | -0.017 [-0.024, -0.010] * |

## Where full Penguin wins and loses

Entries give counts of favorable / unresolved / unfavorable cells. Unresolved includes exact ties and intervals spanning zero. Each cell has equal weight in these counts.

| Mode | Reference | Peak | Hot events | Spread | Fairness |
|---|---|---|---|---|---|
| lifetime | NoRotation | 22 / 0 / 0 | 10 / 0 / 12 | 22 / 0 / 0 | 22 / 0 / 0 |
| lifetime | RoundRobin | 14 / 3 / 5 | 17 / 1 / 4 | 15 / 3 / 4 | 5 / 1 / 16 |
| lifetime | LeastLoaded | 11 / 1 / 10 | 19 / 2 / 1 | 13 / 2 / 7 | 5 / 1 / 16 |
| lifetime | ThermalAware | 7 / 2 / 13 | 12 / 4 / 6 | 4 / 1 / 17 | 5 / 0 / 17 |
| batch | NoRotation | 44 / 0 / 0 | 31 / 0 / 13 | 44 / 0 / 0 | 44 / 0 / 0 |
| batch | RoundRobin | 34 / 7 / 3 | 33 / 4 / 7 | 35 / 6 / 3 | 14 / 0 / 30 |
| batch | LeastLoaded | 28 / 7 / 9 | 34 / 6 / 4 | 33 / 3 / 8 | 16 / 1 / 27 |
| batch | ThermalAware | 21 / 7 / 16 | 20 / 13 / 11 | 10 / 3 / 31 | 14 / 1 / 29 |

## Rotation effects

For each individual transfer, replay the following tick with that transfer omitted, retaining all other simultaneous transfers, applying the same expiry or clearing, and rescheduling the identical next arrivals. Compare the actual fleet maximum to that counterfactual within 1e-9 °C. Counts measure one-round effects. Effects of simultaneous transfers need not add. The last wave occurs on round 99, so every transfer has a following tick.

| Mode, full Penguin | Valid runs | Transfers/run | Changed/run | Changed total | Lowered | Raised |
|---|---:|---:|---:|---:|---:|---:|
| lifetime | 4400 | 66.30 | 31.44 | 138330 | 45996 | 92334 |
| batch | 8800 | 45.18 | 15.88 | 139717 | 55456 | 84261 |

## Skipped cells

A cell is skipped when any policy's mean temperature over all servers, rounds and seeds exceeds 90 °C. [cells.csv](cells.csv) lists every tested cell, each policy's temperature, and which policies triggered the check.

| Mode | Interval | Arrivals/round | Hard probability | Highest policy mean °C |
|---|---:|---:|---:|---:|
| lifetime | 5 | 3 | 0.5 | 99.18 |
| lifetime | 8 | 2 | 0.5 | 103.16 |
| lifetime | 8 | 3 | 0.2 | 96.94 |
| lifetime | 8 | 3 | 0.3 | 110.50 |
| lifetime | 8 | 3 | 0.5 | 137.92 |
| batch | 8 | 3 | 0.5 | 94.08 |

[All within-cell contrasts](paired.csv) | [All paired lifetime-minus-batch contrasts](lifetime_minus_batch.csv) | [All scheduler and per-server metrics](summary.csv)

Reproduce from the repository root with `python -m backend.sim.round3b`.
