"""Cases for the "The Hidden Qubit" challenge: find out which state is in the box by measuring it.

The server makes the cases, records the guesses and works out the score. Measuring is free and
unlimited in this game, so the results of many measurements are drawn in advance and sent with
the case. That way pressing a lens needs no request, which matters when a whole class plays.
"""

import math
import random

KIND = "hidden_qubit"
TASK_COUNT = 10
# How often each lens can be pressed, and how many shots one press fires. The link is sent in
# blocks of LINK_PHOTONS, enough for every button in the game many times over.
PRESSES = 100
LINK_PHOTONS = 100
LINK_BLOCKS = 300
BASES = {"Z": 2, "X": 0, "Y": 1}
STATES = {
    "|0⟩": (0, 0, 1),
    "|1⟩": (0, 0, -1),
    "|+⟩": (1, 0, 0),
    "|−⟩": (-1, 0, 0),
    "|+i⟩": (0, 1, 0),
    "|−i⟩": (0, -1, 0),
}
NAMES = list(STATES)


def _tilt(degrees):
    """|0⟩ after Ry(degrees), as a Bloch vector."""
    return (math.sin(math.radians(degrees)), 0, math.cos(math.radians(degrees)))


def _chance_of_zero(vector, basis) -> float:
    return min(1.0, max(0.0, (1 + vector[BASES[basis]]) / 2))


def _percent(value) -> str:
    return f"{round(100 * value)}%"


def _count(shots, chance) -> int:
    """How many of `shots` succeed. Large numbers use the normal curve, which is far quicker."""
    if shots <= 100:
        return sum(random.random() < chance for _ in range(shots))
    spread = math.sqrt(shots * chance * (1 - chance))
    return min(shots, max(0, round(random.gauss(shots * chance, spread))))


def _case(level, name, story, options, hint, why, shots):
    """options: (label, Bloch vector) pairs, or (label, intercepted fraction) when shots is None."""
    options = random.sample(options, len(options))
    answer = random.randrange(len(options))
    secret = options[answer][1]
    if shots is None:
        samples = {"link": []}
        for _ in range(LINK_BLOCKS):
            kept = _count(LINK_PHOTONS, 0.5)
            samples["link"].append([kept, _count(kept, secret / 4)])
        why += f" Expected error rate: {_percent(secret / 4)}."
    else:
        chances = {basis: _chance_of_zero(secret, basis) for basis in BASES}
        samples = {basis: [_count(shots, chance) for _ in range(PRESSES)] for basis, chance in chances.items()}
        why += " Expected bit 1 rates: " + " · ".join(f"{basis} {_percent(1 - chance)}" for basis, chance in chances.items()) + "."
    return {
        "level": level,
        "name": name,
        "story": story,
        "options": [label for label, _ in options],
        "vectors": None if shots is None else [vector for _, vector in options],
        "answer": answer,
        "hint": hint,
        "why": why,
        "shots": shots or LINK_PHOTONS,
        "samples": samples,
        "guesses": [],
        "hint_used": False,
        "closed": False,
        "solved": False,
        "points": 0,
        "seconds": 0,
    }


def _pair_cases():
    texts = [
        ("At the poles", "North pole or south pole?", "Z"),
        ("The hidden sign", "Two suspects that look identical in Z.", "X"),
        ("The quarter turn", "A quarter turn of phase, but which way?", "Y"),
    ]
    cases = []
    for level, (name, story, basis) in enumerate(texts):
        zero, one = NAMES[2 * level : 2 * level + 2]
        cases.append(
            _case(
                level,
                name,
                story,
                [(zero, STATES[zero]), (one, STATES[one])],
                f"Choose {basis}. A 0 identifies {zero} and a 1 identifies {one}.",
                f"The {basis} basis distinguishes this pair in one ideal shot.",
                20,
            )
        )
    return random.sample(cases, len(cases))


def _four_suspects():
    return _case(
        3,
        "Four suspects",
        "Four suspects. Only one fits every lens.",
        [(name, STATES[name]) for name in random.sample(NAMES, 4)],
        "Try all three bases. Look for one with the same bit every time.",
        "A basis state is definite on its own axis and balanced on the two others.",
        20,
    )


def _unknown_tilt():
    angles = random.choice([(0, 60, 120, 180), (30, 60, 120, 150), (15, 60, 105, 150), (30, 75, 120, 165)])
    rates = " · ".join(f"{angle}° → {_percent(1 - _chance_of_zero(_tilt(angle), 'Z'))}" for angle in angles)
    return _case(
        4,
        "The unknown tilt",
        "Esha tilted |0⟩ with Ry. By how much?",
        [(f"Ry {angle}°", _tilt(angle)) for angle in angles],
        f"Expected Z bit 1 rates: {rates}",
        "The probability of 1 in Z is sin²(θ/2). Larger angles up to 180° give more ones.",
        100,
    )


def _mixed_impostor():
    left_out = random.randrange(3)
    pure = [(name, STATES[name]) for index, name in enumerate(NAMES) if index // 2 != left_out]
    return _case(
        5,
        "The mixed impostor",
        "One suspect is just a coin flipping |0⟩ or |1⟩. Who is in the box?",
        [*pure, ("Fair mixture", (0, 0, 0))],
        "Look for balance on every axis. Each pure candidate has one definite basis.",
        "The fair mixture has zero coherence and no preferred axis. A balanced result on just one axis is inconclusive.",
        100,
    )


def _phase_flip_line():
    rates = random.choice([(0, 15, 30, 50), (5, 20, 35, 50), (0, 10, 25, 45)])
    basis = random.choice("XY")
    is_minus = random.randrange(2)
    sent = NAMES[(2 if basis == "X" else 4) + is_minus]
    return _case(
        6,
        "The phase-flip line",
        f"Akshay sends {sent} down a line that flips its phase at random. How often?",
        [(f"{rate}% phase flips", tuple(part * (1 - rate / 50) for part in STATES[sent])) for rate in rates],
        f"Read {basis}. The fraction of bit {1 - is_minus} estimates the flip rate.",
        "Z flips exchange the two opposite states of this basis. Counts fluctuate, particularly in small samples.",
        100,
    )


def _reconstruct():
    tilt = random.choice([45, 60, 120, 135])
    turn = random.choice([30, 45, 60])

    def state(theta, phi):
        theta, phi = math.radians(theta), math.radians(phi)
        return (math.sin(theta) * math.cos(phi), math.sin(theta) * math.sin(phi), math.cos(theta))

    return _case(
        7,
        "Reconstruct the state",
        "Esha used Ry(θ) then Rz(φ). Recover both angles.",
        [
            (f"θ {theta}° · φ {phi}°", state(theta, phi))
            for phi in (turn, 180 - turn, 180 + turn, 360 - turn)
            for theta in (tilt, 180 - tilt)
        ],
        "Z zero above 50% indicates θ below 90°. X and Y zero biases give the signs of cos φ and sin φ.",
        "The Z component is cos θ. X and Y give sin θ times cos φ and sin φ respectively.",
        500,
    )


def _diagnose_noise():
    angle = random.choice([45, 60, 75])
    rate = random.choice([0.3, 0.4, 0.5])
    x, _, z = _tilt(angle)
    return _case(
        8,
        "Diagnose the noise",
        f"Ry({angle}°)|0⟩ went through one noise channel at {_percent(rate)}. Which one?",
        [
            ("Bit flip", (x, 0, z * (1 - 2 * rate))),
            ("Phase flip", (x * (1 - 2 * rate), 0, z)),
            ("Relaxation to zero", (x * math.sqrt(1 - rate), 0, z * (1 - rate) + rate)),
            ("Depolarisation", (x * (1 - rate), 0, z * (1 - rate))),
        ],
        f"Ideal zero rates: X {_percent((1 + x) / 2)}, Z {_percent((1 + z) / 2)}. Bit flips preserve X, phase flips "
        "preserve Z, relaxation raises Z, depolarisation reduces both biases.",
        "A tilted input exposes changes in two components. Relaxation favours zero. Depolarisation shortens the "
        "entire Bloch vector.",
        500,
    )


def _audit_link():
    rates = random.choice([(0, 25, 50, 100), (0, 40, 70, 100), (0, 30, 60, 90)])
    return _case(
        9,
        "Audit the quantum link",
        "BB84 link. How many photons did Esha intercept?",
        [(f"{rate}% intercepted", rate / 100) for rate in rates],
        "Send several thousand photons. Multiply the sifted error rate by four to estimate the intercepted fraction.",
        "Every intercepted photon has a ½ chance of a wrong basis and then a ½ chance of an error among matching "
        "bases. Real errors alone cannot identify Esha.",
        None,
    )


def make_tasks() -> list[dict]:
    """Ten cases, each harder than the last. Only the first three come in a random order."""
    return [
        *_pair_cases(),
        _four_suspects(),
        _unknown_tilt(),
        _mixed_impostor(),
        _phase_flip_line(),
        _reconstruct(),
        _diagnose_noise(),
        _audit_link(),
    ]


# Needed only while a case is played. They are removed once the whole run is over: the
# measurements drawn in advance are most of a stored run, and every list of results reads it.
PLAY_ONLY = ("samples", "vectors", "story", "hint", "hint_used", "shots")


def tries_left(task: dict) -> int:
    """With two options a second try would always be right, so there is only one."""
    return 0 if task["closed"] else (1 if len(task["options"]) == 2 else 2) - len(task["guesses"])


def worth(task: dict) -> float:
    """Points for a right guess now: the second try halves them."""
    points = 0.5 ** len(task["guesses"])
    return 1 if points == 1 else points


def guess(task: dict, choice) -> bool:
    """Mark a guess. False if it cannot count: not an option, already tried, or the case is closed."""
    if task["closed"] or type(choice) is not int or not 0 <= choice < len(task["options"]):
        return False
    if choice in task["guesses"]:
        return False
    points = worth(task)
    task["guesses"].append(choice)
    if choice == task["answer"]:
        task.update(solved=True, points=points, closed=True)
    elif tries_left(task) == 0:
        task["closed"] = True
    return True


def public_task(task: dict) -> dict:
    """The case while it is being played.

    It includes the answer, so the page can mark a guess at once instead of waiting for the
    server. The page still sends every guess, and the score is worked out here from those.
    Only the current case is sent, and each participant's answers are drawn at random.
    """
    shown = {key: task[key] for key in ("name", "story", "options", "vectors", "shots", "samples", "guesses", "points")}
    return {
        **shown,
        "difficulty": "Easy" if task["level"] < 4 else "Medium" if task["level"] < 7 else "Hard",
        "worth": worth(task),
        "tries_left": tries_left(task),
        "closed": task["closed"],
        "answer": task["answer"],
        "why": task["why"],
    }


def review(task: dict) -> dict:
    """The case in the results, after the whole challenge is over."""
    return {
        "name": task["name"],
        "answer": task["options"][task["answer"]],
        "guesses": [task["options"][choice] for choice in task["guesses"]],
        "closed": task["closed"],
        "why": task["why"],
    }
