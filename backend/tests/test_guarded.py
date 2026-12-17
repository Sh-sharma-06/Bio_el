from backend.sim.scheduler import GuardedPenguin
from backend.sim.server import Server


def test_guard_rejects_equal_predicted_temps():
    donor, recipient = Server(1, temp=60), Server(2, temp=60)
    donor.load = 20
    GuardedPenguin([donor, recipient], rotation_interval=1).end_round()
    assert (donor.load, recipient.load) == (20, 0)


def test_second_donor_cannot_overheat_shared_recipient():
    fleet = [Server(1, temp=61), Server(2, temp=60), Server(4, temp=61)]
    fleet[0].load = fleet[2].load = 40
    GuardedPenguin(fleet, rotation_interval=1).end_round()
    assert [s.load for s in fleet] == [20, 20, 40]


def test_guard_projects_after_due_work_expires():
    donor, recipient = Server(1, temp=60), Server(2, temp=60)
    donor.load = 20
    GuardedPenguin([donor, recipient], rotation_interval=1).end_round(expiring=[10, 0])
    assert (donor.load, recipient.load) == (10, 10)

def test_logged_guard_counts_match_proposals_and_moves():
    from backend.sim.experiment import run_policy
    from backend.sim.tasks import TaskGenerator

    rng = TaskGenerator(42, 0.5, 3)
    workload = [rng.generate_round() for _ in range(100)]
    trace = []
    logged = run_policy(GuardedPenguin, workload, task_lifetime=5, trace=trace, log_guard=True)
    original = run_policy(GuardedPenguin, workload, task_lifetime=5)
    assert all(logged[key] == value for key, value in original.items())
    assert logged["guard_accepted"] == sum(len(row["transfers"]) for row in trace)
    assert 0 < logged["guard_blocked"] < logged["guard_proposals"]
    assert logged["guard_blocked"] + logged["guard_accepted"] == logged["guard_proposals"]
