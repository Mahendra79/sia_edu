"""The "Quantum Core" duel: two participants from different teams play one game on a 9x9 board.

The game itself runs in both browsers, which start from the same seed and send each other only
the moves (through Supabase Realtime, with this server keeping a copy). Both pages then report
who won; the result counts when the two reports agree. A win is worth the whole score, a draw
half of it and a loss nothing.
"""

KIND = "quantum_core"
# The score of a win. Kept as the challenge's "task count", which is what a challenge is worth.
TASK_COUNT = 50
POINTS = {"win": TASK_COUNT, "draw": TASK_COUNT // 2, "loss": 0}
BOARD = 81
GATE_COUNT = 6


def make_tasks() -> list[dict]:
    """One "task": the game. `match` is filled in once the player is paired."""
    return [{"level": 0, "solved": False, "points": 0, "seconds": 0, "possible": TASK_COUNT, "match": None}]


def clean_move(move) -> list | None:
    """A move as the pages send it: [from, to, gate, partner], partner null unless entangling."""
    if not isinstance(move, list) or len(move) != 4:
        return None
    start, end, gate, partner = move
    numbers = (start, end, gate) + (() if partner is None else (partner,))
    if any(type(value) is not int for value in numbers):
        return None
    if not (0 <= start < BOARD and 0 <= end < BOARD and 0 <= gate < GATE_COUNT):
        return None
    if partner is not None and not 0 <= partner < BOARD:
        return None
    return [start, end, gate, partner]
