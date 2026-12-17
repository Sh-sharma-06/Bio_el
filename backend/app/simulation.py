"""Incremental adapter for the frozen CLI's assign, tick, wave, expiry sequence."""
from collections import Counter, deque
from copy import copy
from uuid import uuid4
from statistics import fmean

from backend.sim.experiment import advance_lifetimes, rotation_transfers
from backend.sim.scheduler import GuardedPenguin, Penguin, Weights, NoRotation, RoundRobin, LeastLoaded, ThermalAware, stress
from backend.sim.server import AMBIENT_TEMP, HEAT_PER_LOAD_UNIT, Server
from backend.sim.tasks import TaskGenerator

from .models import DEFAULT_CONFIG, QueuedTask, SimConfig, TaskRequest


class Simulation:
    def __init__(self, config: SimConfig = DEFAULT_CONFIG):
        self.config = config
        self.round = 0
        self.cooling_efficiency = None
        self.queue = deque()
        self.assignments = deque(maxlen=20)
        self.tracked_tasks = deque(maxlen=20)
        self.servers = [Server(i) for i in range(1, 11)]
        self.generator = TaskGenerator(config.seed, config.hard_probability, config.arrivals_per_round)
        if config.scheduler == "penguin":
            factory = GuardedPenguin if config.guard_enabled else Penguin
            self.scheduler = factory(self.servers, Weights(config.w1, config.w2, config.w3), config.T)
        else:
            factory = {"none": NoRotation, "round_robin": RoundRobin, "least_loaded": LeastLoaded,
                       "thermal_aware": ThermalAware}[config.scheduler]
            self.scheduler = factory(self.servers)
        self.cohorts = [Counter() for _ in self.servers]
        self.last = self.snapshot([], [], False, [])

    def enqueue(self, request: TaskRequest):
        task = QueuedTask(id=uuid4().hex, **request.model_dump())
        self.queue.append(task)
        self.last["queue"] = [item.model_dump() for item in self.queue]

    def preset_servers(self, items):
        by_id = {s.id: s for s in self.servers}
        seen = set()
        for item in items:
            if item.id in seen or item.id not in by_id:
                raise ValueError(f"invalid or duplicate server id {item.id}")
            seen.add(item.id)
        if self.config.clearing_mode == "lifetime":
            expiry = self.round + self.config.task_lifetime
        else:
            expiry = self.round + (self.config.clear_every - (self.round % self.config.clear_every))
        for item in items:
            server = by_id[item.id]
            server.temp = float(item.temp)
            server.load = int(item.load)
            server.hard_exposure = int(item.hard_exposure)
            cohort = self.cohorts[server.id - 1]
            cohort.clear()
            if server.load > 0:
                cohort[expiry] = server.load
        self.last = self.snapshot([], [], False, self.last.get("round_assignments", []))

    def _assign_with_trace(self, task, task_payload, expiry, source):
        candidates = []
        penguin = isinstance(self.scheduler, Penguin)
        hottest = max(s.temp for s in self.servers)
        exclude_hot = penguin and task.kind == "hard" and any(s.temp < hottest for s in self.servers)
        for s in self.servers:
            base, added = copy(s), copy(s)
            base.tick()
            added.assign(task)
            added.tick()
            candidates.append(dict(id=s.id, temp=s.temp, load=s.load, exposure=s.hard_exposure,
                                   score=stress(s, self.scheduler.weights) if penguin else None,
                                   eligible=not (exclude_hot and s.temp == hottest),
                                   without_task=base.temp, with_task=added.temp))
        dest = self.scheduler.assign(task)
        chosen = next(c for c in candidates if c["id"] == dest.id)
        heat_delta = HEAT_PER_LOAD_UNIT * task.load
        heaviness = (
            f"Heavy/hard burden ({task.load} u ≥ 25 u; +{heat_delta:.1f} °C/tick)"
            if task.kind == "hard"
            else f"Light/easy burden ({task.load} u < 25 u; +{heat_delta:.1f} °C/tick)"
        )
        cond = f"{chosen['temp']:.1f} °C, {chosen['load']} u load, {chosen['exposure']} hard jobs"
        if self.config.scheduler == "penguin":
            others = [c for c in candidates if c["id"] != dest.id and c["eligible"]]
            runner = min(others, key=lambda c: (c["score"], c["id"])) if others else None
            excl = [c for c in candidates if not c["eligible"]]
            excl_note = (
                f" Excluded {len(excl)} hottest server(s) at {hottest:.1f} °C because the task is hard."
                if excl else " All servers eligible."
            )
            cmp_note = f" Next-best eligible: Server {runner['id']} (stress {runner['score']:.4f})." if runner else ""
            reason = (
                f"{heaviness}.{excl_note} Chose Server {dest.id} ({cond}) with lowest eligible stress "
                f"{chosen['score']:.4f}.{cmp_note}"
            )
        elif self.config.scheduler == "thermal_aware":
            others = [c for c in candidates if c["id"] != dest.id]
            runner = min(others, key=lambda c: (c["temp"], c["id"])) if others else None
            cmp_note = f" Next-coolest: Server {runner['id']} at {runner['temp']:.1f} °C." if runner else ""
            reason = f"{heaviness}. Chose coolest Server {dest.id} ({cond}).{cmp_note}"
        elif self.config.scheduler == "least_loaded":
            others = [c for c in candidates if c["id"] != dest.id]
            runner = min(others, key=lambda c: (c["load"], c["id"])) if others else None
            cmp_note = f" Next-lightest: Server {runner['id']} at {runner['load']} u." if runner else ""
            reason = f"{heaviness}. Chose least-loaded Server {dest.id} ({cond}).{cmp_note}"
        elif self.config.scheduler == "round_robin":
            reason = f"{heaviness}. Round-robin selected Server {dest.id} ({cond}) in ring sequence."
        else:
            reason = f"{heaviness}. Fixed policy always assigns to Server 1 ({cond})."
        self.cohorts[dest.id - 1][expiry] += task.load
        return dict(task=task_payload, round=self.round, server=dest.id,
                    scheduler=self.config.scheduler, reason=reason, source=source, candidates=candidates)

    def snapshot(self, tasks, transfers, rotation, round_assignments=()):
        mean = fmean(s.temp for s in self.servers)
        tracked = [
            {**t, "holdings": dict(t["holdings"]), "movements": list(t["movements"])}
            for t in self.tracked_tasks
        ]
        return dict(heat_per_load_unit=HEAT_PER_LOAD_UNIT, queue=[t.model_dump() for t in self.queue],
                    recent_assignments=list(self.assignments), round_assignments=list(round_assignments),
                    tracked_tasks=tracked,
                    round=self.round, scheduler=self.config.scheduler, cooling_efficiency=self.cooling_efficiency,
                    servers=[dict(id=s.id, temp=s.temp, cpu=s.cpu, load=s.load,
                                  health=s.health, hard_exposure=s.hard_exposure) for s in self.servers],
                    incoming_tasks=[dict(type=t.kind, units=t.load) for t in tasks],
                    transfers=transfers, transfers_proposed=len(transfers),
                    transfers_blocked=sum(t["blocked_by_guard"] for t in transfers),
                    rotation_event=rotation, overheating_now=[s.id for s in self.servers if s.temp >= 65],
                    mean_temp=mean, saturated=mean > 90)

    def step(self):
        self.round += 1
        config = self.config
        lifetime = config.clearing_mode == "lifetime"
        tasks = self.generator.generate_round()
        round_decisions = []
        for idx, task in enumerate(tasks, 1):
            expiry = (self.round + config.task_lifetime - 1 if lifetime else
                      self.round + (-self.round % config.clear_every))
            duration = expiry - self.round + 1
            payload = dict(
                id=f"r{self.round}-a{idx}",
                name=f"{task.kind.capitalize()} arrival #{idx}",
                details=f"Automatic {task.kind} arrival ({task.load} units, {duration} rounds)",
                load=task.load,
                duration=duration,
            )
            round_decisions.append(self._assign_with_trace(task, payload, expiry, "arrival"))
        decision = None
        queued_task = None
        if self.queue:
            queued_task = self.queue.popleft()
            decision = self._assign_with_trace(queued_task, queued_task.model_dump(), self.round + queued_task.duration - 1, "queue")
            round_decisions.append(decision)
            tasks.append(queued_task)
        excess = sum(s.temp - AMBIENT_TEMP for s in self.servers)
        cooling = sum((s.temp - AMBIENT_TEMP) * s.cooling_rate for s in self.servers)
        self.cooling_efficiency = 100 * cooling / excess if excess > 0 else None
        for server in self.servers:
            server.tick()
        for item in round_decisions:
            item["actual_temp"] = self.servers[item["server"] - 1].temp
        for entry in self.tracked_tasks:
            if entry["status"] == "working" and entry["holdings"]:
                temps = [self.servers[sid - 1].temp for sid in entry["holdings"]]
                entry["current_temp"] = max(temps)
                entry["peak_temp"] = max(entry["peak_temp"], entry["current_temp"])
                entry["temp_rise"] = entry["current_temp"] - entry["initial_temp"]
                entry["remaining_rounds"] = max(0, entry["expiry_round"] - self.round)
        if decision and queued_task:
            self.assignments.appendleft(decision)
            chosen = next(c for c in decision["candidates"] if c["id"] == decision["server"])
            actual = decision["actual_temp"]
            self.tracked_tasks.appendleft(dict(
                id=queued_task.id,
                name=queued_task.name,
                load=queued_task.load,
                duration=queued_task.duration,
                kind=queued_task.kind,
                assigned_round=self.round,
                expiry_round=self.round + queued_task.duration - 1,
                remaining_rounds=max(0, queued_task.duration - 1),
                assigned_server=decision["server"],
                status="working",
                initial_temp=chosen["temp"],
                after_assign_temp=actual,
                current_temp=actual,
                peak_temp=actual,
                temp_rise=actual - chosen["temp"],
                holdings={decision["server"]: queued_task.load},
                movements=[],
            ))

        wave = isinstance(self.scheduler, Penguin) and config.wave_enabled
        scheduled = wave and self.round % config.T == 0
        proposals, moves = [], []
        if scheduled:
            proposals = list(self.scheduler._proposals())
            before = [s.load for s in self.servers]
            scores = [stress(s, self.scheduler.weights) for s in self.servers]
        if wave:
            if lifetime and isinstance(self.scheduler, GuardedPenguin):
                self.scheduler.end_round(expiring=[c[self.round] for c in self.cohorts])
            else:
                self.scheduler.end_round()
        if scheduled:
            moves = rotation_transfers(self.servers, before, scores)
        advance_lifetimes(self.servers, self.cohorts, moves, self.round)
        accepted = set(moves)
        for i, j, units in proposals:
            donor_id, target_id = self.servers[i].id, self.servers[j].id
            donor_temp, target_temp = self.servers[i].temp, self.servers[j].temp
            if (i, j, units) not in accepted:
                for entry in self.tracked_tasks:
                    held = entry["holdings"].get(donor_id, 0)
                    if entry["status"] == "working" and held > 0:
                        entry["movements"].append(dict(
                            round=self.round, from_server=donor_id, to_server=target_id,
                            units=min(units, held), blocked_by_guard=True,
                            donor_temp=donor_temp, target_temp=target_temp,
                        ))
            else:
                remaining_move = units
                for entry in reversed(self.tracked_tasks):
                    if remaining_move <= 0:
                        break
                    held = entry["holdings"].get(donor_id, 0)
                    if entry["status"] == "working" and held > 0:
                        take = min(remaining_move, held)
                        entry["holdings"][donor_id] = held - take
                        if entry["holdings"][donor_id] == 0:
                            del entry["holdings"][donor_id]
                        entry["holdings"][target_id] = entry["holdings"].get(target_id, 0) + take
                        entry["movements"].append(dict(
                            round=self.round, from_server=donor_id, to_server=target_id,
                            units=take, blocked_by_guard=False,
                            donor_temp=donor_temp, target_temp=target_temp,
                        ))
                        remaining_move -= take
        for entry in self.tracked_tasks:
            if entry["status"] == "working" and self.round >= entry["expiry_round"]:
                entry["status"] = "completed"
                entry["remaining_rounds"] = 0
                entry["holdings"] = {}
        transfers = [{"from": self.servers[i].id, "to": self.servers[j].id, "units": units,
                      "blocked_by_guard": (i, j, units) not in accepted} for i, j, units in proposals]
        self.last = self.snapshot(tasks, transfers, scheduled, round_decisions)
