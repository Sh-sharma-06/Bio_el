# Penguin simulation API

Run from the repository root with CPython 3.14. The verified runtime is 3.14.4. Install into an active virtual environment and use one worker for the shared, in-memory simulation.

```sh
python -m pip install -e ".[test]"
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --workers 1
python -m pytest -q
```

The live dashboard is at `/`. Interactive OpenAPI docs are at `/docs`, ReDoc at `/redoc`, and the schema at `/openapi.json`. The API allows cross-origin HTTP requests from `http://localhost:5173`.

## Configuration and presets

`GET /sim/config` returns the complete active configuration. `PUT /sim/config` accepts a complete JSON replacement, returns the accepted configuration, pauses the clock, and starts a fresh seeded simulation at round zero. Validation errors return 422 and preserve the current run.

The default is the Round 3d recommended scheduler with the stress workload. Example PUT body:

```json
{"scheduler":"penguin","w1":1,"w2":1,"w3":0,"T":2,"wave_enabled":true,"guard_enabled":true,"clearing_mode":"lifetime","task_lifetime":4,"clear_every":5,"arrivals_per_round":2,"hard_probability":0.3,"seed":0}
```

| Field | Accepted values and meaning |
|---|---|
| scheduler | penguin, thermal_aware, round_robin, least_loaded, none. The none policy assigns to server 1. |
| w1, w2, w3 | Finite, nonnegative temperature, load and hard-exposure weights. Only Penguin uses them. |
| T | Positive integer rotation period in rounds. |
| wave_enabled, guard_enabled | Boolean. Waves apply to Penguin. Guarding filters proposals on enabled waves. |
| clearing_mode | lifetime or batch. |
| task_lifetime | Positive integer D. Each task heats for D ticks. Moved work retains its expiry. |
| clear_every | Positive integer K. Batch mode clears all server loads after every Kth tick and wave. |
| arrivals_per_round | Nonnegative integer. Zero generates an idle round. |
| hard_probability | Number from 0 to 1 inclusive. |
| seed | Integer task-stream seed. Reset replays it. |

`GET /sim/presets` returns two maps. Under `schedulers`, recommended, full_penguin, wave_off, thermal_aware and round_robin are complete PUT bodies. Under `workloads`, mild (D=5, one arrival, 0.3 hard) and stress (D=4, two arrivals, 0.3 hard) are field overrides for a lifetime configuration. Apply the chosen overrides to a complete configuration before sending PUT. Full Penguin uses w3=1, T=3 and an unguarded wave. Wave-off retains full Penguin placement.

## Control and live state

All clients share one clock and fleet. The following requests have no body and return the same state schema used by the WebSocket.

| Request | Effect |
|---|---|
| GET /sim/state | Read the latest snapshot and current running flag. Initial round is 0. |
| POST /sim/start | Start or resume. First automatic round follows a one-second delay. Repeated starts are idempotent. |
| POST /sim/stop | Pause and retain state, RNG and outstanding work. |
| POST /sim/reset | Pause, discard progress, replay the current configuration from round 0. |
| POST /sim/step | Execute one round while paused. Returns 409 while the clock is running. |

`PUT /sim/speed` accepts `{"multiplier":2}` and returns the live state. Supported multipliers are 0.5, 1 and 2. The next clock sleep uses the selected speed. Manual steps always advance one round.

`WS /ws/state` pushes one text JSON message per completed round, including manual steps. No subscription or client message is required. Connect before stepping. Use GET for the initial snapshot. Control commands that do not advance a round return their state over HTTP only. A slow subscriber that exhausts its queue is disconnected with code 1013. Reconnect and fetch the current snapshot to resume.

| JSON field | Meaning |
|---|---|
| round, scheduler, running | Completed round number, configured policy name and clock state at emission. |
| servers | Five objects in ring order. Each has id, temp (degrees C), cpu (%), load (units), health (Healthy, Warning or Critical), hard_exposure (cumulative assigned hard jobs). Exposure stays visible for w3=0. |
| incoming_tasks | Ordered objects with type easy or hard and units 5 or 25. |
| transfers | One object per proposal with integer from, to and units plus boolean blocked_by_guard. Only entries with false moved work. |
| transfers_proposed, transfers_blocked | Per-round counts, including zero on rounds without proposals. |
| rotation_event | True on a scheduled, enabled Penguin wave, including a wave with no eligible donors. |
| overheating_now | IDs at or above 65 degrees C after the tick. |
| mean_temp, saturated | Current five-server arithmetic mean and whether it strictly exceeds 90 degrees C. A saturated live run keeps running. |
| speed, elapsed_seconds | Clock multiplier and accumulated wall time spent running since reset. |
| cooling_efficiency | Percentage of the pre-tick fleet temperature excess above ambient dissipated by model cooling. Null when there is no excess to dissipate. |

Temperatures are sampled after heating. Load and CPU reflect end-of-round rotation and expiry or batch clearing. A rotation proposal refers to work before expiry. Server IDs start at 1.

## Experiments

| Request | Response |
|---|---|
| GET /experiments/latest | Reads results/round3d/summary.json on each request. Returns 404 if the file is absent. |
| POST /experiments/run | No body. Queues the fixed Round 3d preregistered experiment independently of live settings. Returns 202 with a job record and job_id. A second submission while active returns 409. |
| GET /experiments/{job_id} | Returns the job record. Unknown IDs return 404. Job IDs and progress are scoped to the server process. |

The job record contains job_id, status (queued, running, completed or failed), completed_cells, total_cells, progress (fraction from 0 to 1), saturated, skipped_cells, results and error. Results become available on completion. Failures include error text. Progress advances after each of eight workload cells. A completed job atomically publishes its result to the latest JSON file.

The latest response and a completed job's results have the same keys:

| Key | Contents |
|---|---|
| metrics | max_peak, overheating_events, degree_rounds_above_65, spread, jain |
| recommended_policy | Archived policy identifier for the recommended Round 3d configuration. |
| results | One row per valid cell and policy with group, D, arrivals, hard_probability, policy, and the five numeric metric means. |
| cells | Every tested cell, with group, D, arrivals, hard_probability, saturated, and saturated_policies. |
| saturated, skipped_cells | Whether any cell was excluded and the list of those cells. A cell is skipped if any policy's temperature averaged over servers, rounds and seeds exceeds 90 degrees C. |
| caveats | Toy-model interpretation, dependence on fixed physics constants, and held-out seeds 1000 through 1199. |

Max peak is the maximum over servers and rounds in each run, averaged across runs. Overheating counts server-rounds at or above 65 degrees C. Degree-rounds sum positive temperature excess above 65. Spread is the mean within-round temperature range. Jain is the hard-job exposure fairness index.

The bundled JSON was exported from the existing Round 3d CSVs. To rebuild it from those files without running simulations, use `python -m backend.app.experiments`.

## Manual task queue

POST /sim/tasks accepts a JSON object with name, optional details, integer load units and integer duration in rounds. It returns 201 and the current state. Each round places generated arrivals first and then dispatches one manual task in FIFO order. A manual task contributes its load for the requested number of ticks, including its assignment tick. Transferred units keep that expiry in both clearing modes. Loads of 25 or more count as hard tasks. Reset and config replacement clear the queue.

State and round messages include queue, recent_assignments (latest 20), and heat_per_load_unit. Each assignment records the task, placement round, scheduler, chosen server, decision rule and all five candidate readings immediately before placement. Candidate with_task and without_task temperatures are one-tick projections including existing work and cooling. actual_temp is the chosen server reading after that tick.
