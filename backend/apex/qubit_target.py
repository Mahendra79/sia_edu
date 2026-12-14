"""Tasks for the "Target the Qubit State" challenge: turn a qubit from a start state onto a target.

A state is two complex amplitudes. The server picks the tasks and checks the gates a
participant pressed, so neither the answer nor the score depends on the browser.
"""

import cmath
import math
import random

KIND = "qubit_target"
_R = math.sqrt(0.5)
_T = cmath.exp(1j * math.pi / 4)
GATES = {
    "H": ((_R, _R), (_R, -_R)),
    "X": ((0, 1), (1, 0)),
    "Y": ((0, -1j), (1j, 0)),
    "Z": ((1, 0), (0, -1)),
    "S": ((1, 0), (0, 1j)),
    "S†": ((1, 0), (0, -1j)),
    "T": ((1, 0), (0, _T)),
    "T†": ((1, 0), (0, _T.conjugate())),
}
ZERO = (1 + 0j, 0j)
EASY = 3
# gates: fewest gates allowed between start and target. show: draw the target arrow.
# equator / pole: where the target may lie. t_gate: whether the shortest route must use T.
LEVELS = [
    {"gates": (1, 1), "show": True, "pole": True, "note": "One gate is enough."},
    {"gates": (1, 2), "show": True, "equator": True, "t_gate": False, "note": "One or two gates. Watch the phase."},
    {
        "gates": (2, 3),
        "show": True,
        "equator": True,
        "t_gate": True,
        "note": "The phase is a multiple of 45°: T or T† helps.",
    },
    {"gates": (3, 3), "show": True, "note": "Three gates."},
    {
        "gates": (3, 3),
        "show": False,
        "equator": False,
        "note": "No arrow: read the chances and the phase. Three gates.",
    },
    {"gates": (3, 4), "show": False, "equator": False, "note": "No arrow. Three or four gates."},
    {"gates": (4, 4), "show": False, "equator": False, "note": "No arrow. Four gates."},
]
TASK_COUNT = len(LEVELS)


def apply(gates, state):
    for gate in gates:
        (a, b), (c, d) = GATES[gate]
        state = (a * state[0] + b * state[1], c * state[0] + d * state[1])
    return state


def _key(state):
    """Equal for states that differ only by a global phase, which nothing can measure."""
    reference = state[0] if abs(state[0]) > 1e-9 else state[1]
    turn = reference.conjugate() / abs(reference)
    # Adding 0.0 turns -0.0 into 0.0, so both give one key.
    return tuple(round(part, 5) + 0.0 for value in state for part in ((value * turn).real, (value * turn).imag))


def _reachable(start, depth):
    """Every state within `depth` gates of `start`, with one shortest list of gates."""
    found = {_key(start): (start, [])}
    edge = [(start, [])]
    for _ in range(depth):
        following = []
        for state, path in edge:
            for gate in GATES:
                moved = apply([gate], state)
                key = _key(moved)
                if key not in found:
                    found[key] = (moved, [*path, gate])
                    following.append(found[key])
        edge = following
    return found


def _fits(level, state, path):
    low, high = level["gates"]
    chance = abs(state[0]) ** 2
    if not low <= len(path) <= high:
        return False
    if not level.get("pole") and (chance < 1e-6 or chance > 1 - 1e-6):
        return False
    if "equator" in level and level["equator"] != (abs(chance - 0.5) < 1e-6):
        return False
    return "t_gate" not in level or level["t_gate"] == any(gate.startswith("T") for gate in path)


def _as_json(state):
    return [[value.real, value.imag] for value in state]


def make_tasks() -> list[dict]:
    """Seven tasks: the easy levels in a random order, then the hard ones in a random order."""
    order = random.sample(range(EASY), EASY) + random.sample(range(EASY, TASK_COUNT), TASK_COUNT - EASY)
    starts = list(_reachable(ZERO, 4).values())
    used_targets = set()
    tasks = []
    for number in order:
        level = LEVELS[number]
        options = []
        while not options:
            start, path_to_start = random.choice(starts)
            if number < EASY and len(path_to_start) > 2:
                continue
            options = [
                (key, state, path)
                for key, (state, path) in _reachable(start, level["gates"][1]).items()
                if key not in used_targets and _fits(level, state, path)
            ]
        key, target, path = random.choice(options)
        used_targets.add(key)
        tasks.append(
            {
                "level": number,
                "start": _as_json(start),
                "target": _as_json(target),
                "path": path,
                "solved": False,
                "seconds": 0,
                "gates": [],
            }
        )
    return tasks


def is_solved(task: dict, gates) -> bool:
    if not isinstance(gates, list) or len(gates) > 500 or any(gate not in list(GATES) for gate in gates):
        return False
    start, target = ([complex(*value) for value in task[name]] for name in ("start", "target"))
    reached = apply(gates, start)
    overlap = sum(a.conjugate() * b for a, b in zip(reached, target))
    return abs(overlap) ** 2 > 1 - 1e-6
