"""Rooms for the "Phase Run" challenge: walk a qubit through a maze of gates to the exit.

The player is a qubit. Each gate tile it steps on acts on it, so the route is the circuit. The
whole run is played in the browser, which gets every room at the start, so moving on needs no
wait. Each room's route is sent in the background when it is done; the server walks it again
on its own copy of the room, so only a route that really reaches the exit in the target state
counts. The score of a room compares its length with the shortest possible route.
"""

import math
import random
from collections import deque

KIND = "phase_run"
# Map symbols: # wall, P start, E exit, * crystal, Q seal (opens once every crystal is held),
# 0 1 + - i j a scanner that lets only that state through, an upper-case letter a gate, and a
# lower-case letter a gate that works once. A, B, C, D are S†, Rx(π/2), Ry(π/2), Rz(π/2).
LEVELS = [
    {"name": "The First Flip", "goal": "1", "map": ["#############", "#P...X....E.#", "#...........#", "#############"]},
    {"name": "The Split", "goal": "+", "map": ["#############", "#P..H......E#", "#...........#", "#############"]},
    {
        "name": "The Phase Key",
        "goal": "i",
        "map": ["#############", "#P..H.......#", "#...........#", "#....S.....E#", "#############"],
    },
    {
        "name": "The X Rotation",
        "goal": "j",
        "map": ["###############", "#P...C....j..E#", "#.######.######", "#...B....######", "###############"],
    },
    {
        "name": "The Y Rotation",
        "goal": "1",
        "map": ["################", "#P...C......1.E#", "#.######.#######", "#..H.....#######", "################"],
    },
    {
        "name": "The Z Rotation",
        "goal": "i",
        "map": ["#################", "#P...D...H...i.E#", "#.##.#.###.######", "#..H............#", "#################"],
    },
    {
        "name": "The First Scanner",
        "goal": "1",
        "map": ["#################", "#P.H..+.Z..X.1.E#", "#######.##.######", "#######..H.######", "#################"],
    },
    {
        "name": "Two Frequencies",
        "goal": "i",
        "map": [
            "###############",
            "#P..BH......+.#",
            "#..###...###..#",
            "#..z...S......#",
            "#.x*z.....iQE.#",
            "###############",
        ],
    },
    {
        "name": "The Wrong Turn",
        "goal": "-",
        "map": [
            "#################",
            "#P..B...H......+#",
            "#...###...###...#",
            "#..Z...D...z*x..#",
            "#...###...###Q..#",
            "#.....-......E..#",
            "#################",
        ],
    },
    {
        "name": "One Way Circuit",
        "goal": "i",
        "map": [
            "#################",
            "#P...hBz*x......#",
            "#..##...z####...#",
            "#....S.....+....#",
            "#..####....##.Q.#",
            "#..x*z..i.....E.#",
            "#################",
        ],
    },
    {
        "name": "The Mirror Maze",
        "goal": "j",
        "map": [
            "###################",
            "#P..B.H..x*z......#",
            "#....###..z..###..#",
            "#..D......Z....+..#",
            "#.##.####..####...#",
            "#....z*x...A...j..#",
            "#..####.....###...#",
            "#..............QE.#",
            "###################",
        ],
    },
    {
        "name": "Phase Prison",
        "goal": "-",
        "map": [
            "###################",
            "#P...H.....z*x....#",
            "#..###..###.z###..#",
            "#.BS...+...h...Z..#",
            "#..###..###..###..#",
            "#.x*z...A.....-...#",
            "#..####....###..Q.#",
            "#...............E.#",
            "###################",
        ],
    },
    {
        "name": "The Scattered Circuit",
        "goal": "i",
        "map": [
            "#####################",
            "#P..H.......#.......#",
            "#..###.###x.#..###..#",
            "#......D.z*z....+...#",
            "#..##..#####..###...#",
            "#.x*zB.Z....h.......#",
            "#..###..##..z###....#",
            "#......A...z*x...iQE#",
            "#####################",
        ],
    },
    {
        "name": "The Grand Circuit",
        "goal": "j",
        "map": [
            "#####################",
            "#P..BH.......#......#",
            "#..###....##..#..##.#",
            "#..x*z.S.....+......#",
            "#..##.#####.##..##..#",
            "#...Z...z*x..h......#",
            "#..###..###..###..#.#",
            "#...A....x*z....j.QE#",
            "#####################",
        ],
    },
    {
        "name": "The Final Vault",
        "goal": "-",
        "map": [
            "#######################",
            "#P..HB....#.....#*x...#",
            "#...###...#...###z..#.#",
            "#...D..+....h....Z....#",
            "#..####.######..###...#",
            "#....z*x.....A........#",
            "#..#####..####.#####..#",
            "#......x....z*x...-...#",
            "#..###...#####....###Q#",
            "#....................E#",
            "#######################",
        ],
    },
]
INTROS = [
    "Walk over X. It flips you from |0⟩ to |1⟩. Then reach the gold exit.",
    "Walk over H. It turns |0⟩ into |+⟩. Then reach the exit.",
    "Walk over H first, then S. Together they make |+i⟩. The order matters.",
    "Two roads: one has Ry, the other Rx. Only one of them makes |−i⟩, and the scanner checks you.",
    "One Ry gate is a quarter turn. You need |1⟩: how many quarter turns is that?",
    "You need H first, then Rz. The straight road has them in the wrong order.",
    "Pass the + scanner, then be |1⟩ at the exit. The straight road leaves you in the wrong state.",
    "Orange pads work only once. Collect the crystal to open the Q seal.",
    "Collect the crystal, open the seal, and watch out: some routes are traps.",
    "Two kinds of trap: orange pads that burn out, and scanners. Plan before you walk.",
    "Two crystals, scanners, and a seal. Plan the whole route.",
    "From here on you only see the tiles near you. A wrong turn can leave you in the wrong state.",
    "Three crystals and more gates. Explore carefully.",
    "Several crystals behind one-use pads. Every step matters.",
    "The final vault: three crystals, rotations, scanners and one-use pads.",
]
TASK_COUNT = len(LEVELS)
# The least a solved room is worth, however long its route.
LEAST_POINTS = 0.25
MAX_MOVES = 3000

VECTORS = {"0": (0, 0, 1), "1": (0, 0, -1), "+": (1, 0, 0), "-": (-1, 0, 0), "i": (0, 1, 0), "j": (0, -1, 0)}
_TURNS = {
    "H": lambda x, y, z: (z, -y, x),
    "X": lambda x, y, z: (x, -y, -z),
    "Y": lambda x, y, z: (-x, y, -z),
    "Z": lambda x, y, z: (-x, -y, z),
    "S": lambda x, y, z: (-y, x, z),
    "A": lambda x, y, z: (y, -x, z),
    "B": lambda x, y, z: (x, -z, y),
    "C": lambda x, y, z: (z, y, -x),
    "D": lambda x, y, z: (-y, x, z),
}
_BY_VECTOR = {vector: name for name, vector in VECTORS.items()}
# GATES["H"]["0"] == "+": every gate maps each of the six states onto another of them.
GATES = {gate: {name: _BY_VECTOR[turn(*vector)] for name, vector in VECTORS.items()} for gate, turn in _TURNS.items()}
STEPS = {"U": (0, -1), "R": (1, 0), "D": (0, 1), "L": (-1, 0)}


def room(level: int, flip_x=False, flip_y=False) -> dict:
    """A room, mirrored as this participant plays it. Mirroring keeps the shortest route the same."""
    rows = LEVELS[level]["map"]
    if flip_x:
        rows = [row[::-1] for row in rows]
    if flip_y:
        rows = rows[::-1]
    tiles = "".join(rows)
    return {
        "rows": rows,
        "width": len(rows[0]),
        "height": len(rows),
        "tiles": tiles,
        "goal": LEVELS[level]["goal"],
        "start": tiles.index("P"),
        "end": tiles.index("E"),
        "crystals": [index for index, tile in enumerate(tiles) if tile == "*"],
        "pads": [index for index, tile in enumerate(tiles) if tile.islower() and tile.upper() in GATES],
    }


def start_state(place: dict) -> tuple:
    # Position, qubit state, crystals held and pads used: the last two as bits.
    return (place["start"], "0", 0, 0)


def step(place: dict, state: tuple, move: str):
    """The state after one move, or None if the move is blocked."""
    position, qubit, held, used = state
    dx, dy = STEPS[move]
    x, y = position % place["width"] + dx, position // place["width"] + dy
    if not (0 <= x < place["width"] and 0 <= y < place["height"]):
        return None
    position = y * place["width"] + x
    tile = place["tiles"][position]
    every_crystal = (1 << len(place["crystals"])) - 1
    if tile == "#" or (tile == "Q" and held != every_crystal):
        return None
    if tile in VECTORS and qubit != tile:
        return None
    if tile == "E" and (qubit != place["goal"] or held != every_crystal):
        return None
    if tile.upper() in GATES and tile not in VECTORS:
        if tile.isupper():
            qubit = GATES[tile][qubit]
        else:
            bit = 1 << place["pads"].index(position)
            if not used & bit:
                qubit = GATES[tile.upper()][qubit]
                used |= bit
    if tile == "*":
        held |= 1 << place["crystals"].index(position)
    return (position, qubit, held, used)


def walk(place: dict, moves):
    """Where the moves lead from the start, or None if one is blocked or comes after the exit."""
    if type(moves) is not str or len(moves) > MAX_MOVES or set(moves) - set(STEPS):
        return None
    state = start_state(place)
    for move in moves:
        if state[0] == place["end"]:
            return None
        state = step(place, state, move)
        if state is None:
            return None
    return state


def shortest(place: dict, state: tuple):
    """The shortest list of moves from this state to the exit, or None if it cannot be reached.

    Takes a second for the larger rooms: used to work out FEWEST_MOVES and in the tests.
    """
    came_from = {state: None}
    queue = deque([state])
    while queue:
        now = queue.popleft()
        if now[0] == place["end"]:
            route = []
            while came_from[now] is not None:
                now, move = came_from[now]
                route.append(move)
            return route[::-1]
        for move in STEPS:
            after = step(place, now, move)
            if after is not None and after not in came_from:
                came_from[after] = (now, move)
                queue.append(after)
    return None


# The length of the shortest route through each room, the same mirrored or not. Worked out once
# with shortest(); test_phase_run checks them.
FEWEST_MOVES = [9, 10, 12, 16, 15, 20, 18, 20, 16, 27, 29, 29, 30, 32, 42]


def make_tasks() -> list[dict]:
    """All rooms in order. Each participant gets each room mirrored at random."""
    return [
        {
            "level": level,
            "flip": [random.random() < 0.5, random.random() < 0.5],
            "fewest": FEWEST_MOVES[level],
            "steps": None,
            "solved": False,
            "points": 0,
            "seconds": 0,
        }
        for level in range(TASK_COUNT)
    ]


def _place(task: dict) -> dict:
    return room(task["level"], *task["flip"])


def worth(task: dict, steps: int) -> float:
    """1 point for the shortest route, less for a longer one.

    Rounded half up, as the page does: round() would round some halves down (0.625 to 0.62),
    and the points shown when a room is cleared would differ from those saved.
    """
    return max(LEAST_POINTS, math.floor(100 * min(1.0, task["fewest"] / steps) + 0.5) / 100)


def solve(task: dict, moves) -> bool:
    """Mark the room solved if the moves reach the exit. False if they do not."""
    place = _place(task)
    state = walk(place, moves)
    if state is None or state[0] != place["end"]:
        return False
    task.update(solved=True, steps=len(moves), points=worth(task, len(moves)))
    return True


def public_task(task: dict) -> dict:
    place = _place(task)
    return {
        "name": LEVELS[task["level"]]["name"],
        "intro": INTROS[task["level"]],
        "level": task["level"],
        "goal": place["goal"],
        "map": place["rows"],
        "fewest": task["fewest"],
        "steps": task["steps"],
        "points": task["points"],
    }


def review(task: dict) -> dict:
    return {
        "name": LEVELS[task["level"]]["name"],
        "steps": task["steps"],
        "fewest": task["fewest"],
    }
