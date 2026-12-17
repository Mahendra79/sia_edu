"""Rules shared by the participant and admin views: what is open to whom, and how everyone is doing."""

from collections import defaultdict
from zoneinfo import ZoneInfo

from django.utils import timezone

from apex import hidden_qubit, phase_run, quantum_core, qubit_target
from apex.models import (
    ApexChallenge,
    ApexChallengeAttempt,
    ApexExplore,
    ApexExploreOpen,
    ApexQuiz,
    ApexQuizAttempt,
    ApexRegistration,
)

# Participants are in India, while the server clock is UTC: "today" must follow them.
PROGRAM_TIMEZONE = ZoneInfo("Asia/Kolkata")
# How many tasks each kind of challenge has.
TASK_COUNTS = {game.KIND: game.TASK_COUNT for game in (hidden_qubit, phase_run, quantum_core, qubit_target)}


# The numbers kept for each day. Their sum over all days is a person's overall result.
DAY_KEYS = (
    "score",
    "possible",
    "quizzes_taken",
    "quizzes_total",
    "time_seconds",
    "challenge_solved",
    "challenge_possible",
    "challenge_time_seconds",
)


def today():
    return timezone.localdate(timezone=PROGRAM_TIMEZONE)


def led_team_ids() -> set[int]:
    """Teams that already have a leader."""
    return set(ApexRegistration.objects.filter(is_leader=True, team__isnull=False).values_list("team_id", flat=True))


def all_explores() -> list[ApexExplore]:
    return list(ApexExplore.objects.defer("content").prefetch_related("teams"))


def is_assigned(explore: ApexExplore, registration: ApexRegistration) -> bool:
    """An explore with no teams picked is for everyone."""
    team_ids = {team.id for team in explore.teams.all()}
    return not team_ids or registration.team_id in team_ids


def explore_day(explore: ApexExplore):
    """A scheduled explore belongs to the India-calendar day it opens. Unscheduled ones have no day."""
    return timezone.localtime(explore.opens_at, PROGRAM_TIMEZONE).date() if explore.opens_at else None


def is_explore_visible(explore: ApexExplore) -> bool:
    """A scheduled explore stays hidden before its day, then stays under that day of the program."""
    day = explore_day(explore)
    return day is None or day <= today()


def is_open(explore: ApexExplore, registration: ApexRegistration, led_teams: set[int]) -> bool:
    """Scheduled explores open at their time, the others once the team has a leader."""
    if explore.opens_at:
        return timezone.now() >= explore.opens_at
    return registration.team_id in led_teams


def is_unlocked(challenge: ApexChallenge) -> bool:
    # A dated challenge opens on its day and stays open after it, so someone who missed it can
    # still play. Its result stays under that day.
    return challenge.is_active and (challenge.date is None or challenge.date <= today())


def opened_explore_ids(registration: ApexRegistration) -> set[int]:
    return set(ApexExploreOpen.objects.filter(registration=registration).values_list("explore_id", flat=True))


def participant_progress(registrations) -> dict[int, dict]:
    """Quiz, challenge and explore progress for each registration id.

    A quiz someone missed counts as zero, so skipping quizzes cannot raise a percentage.
    A challenge counts the same way, but only once a participant has started it, so adding
    one does not lower everyone's percentage before anyone could play.

    "days" holds the same numbers per date. A quiz or challenge belongs to its own date. A
    challenge without a date belongs to the day the person played it, or if they never did, to
    the day it was first played by anyone.
    """
    registrations = list(registrations)
    quizzes = list(ApexQuiz.objects.filter(is_published=True, date__lte=today()))
    attempts = defaultdict(dict)
    user_ids = [registration.user_id for registration in registrations]
    for attempt in ApexQuizAttempt.objects.filter(quiz__in=quizzes, user_id__in=user_ids):
        attempt.close_if_expired()
        if attempt.submitted_at:
            attempts[attempt.user_id][attempt.quiz_id] = attempt
    runs = defaultdict(dict)
    held = {}
    totals = {}
    # A challenge counts for everyone once anyone has played it. That is read without the runs
    # themselves, which are large: a team leader's portal asks for this on every refresh.
    everyone = ApexChallengeAttempt.objects.filter(user__apex_registration__isnull=False, is_practice=False)
    for challenge_id, date, kind, started_at in everyone.values_list(
        "challenge_id", "challenge__date", "challenge__kind", "started_at"
    ):
        day = date or timezone.localdate(started_at, PROGRAM_TIMEZONE)
        held[challenge_id] = min(day, held.get(challenge_id, day))
        totals.setdefault(challenge_id, TASK_COUNTS.get(kind, 0))
    # Only the runs of the people asked about are loaded.
    for run in ApexChallengeAttempt.objects.filter(user_id__in=user_ids, is_practice=False).select_related("challenge"):
        run.close_if_expired()
        day = run.challenge.date or timezone.localdate(run.started_at, PROGRAM_TIMEZONE)
        totals[run.challenge_id] = run.possible
        runs[run.user_id][run.challenge_id] = (day, run)
    explores = all_explores()
    opened = defaultdict(set)
    for registration_id, explore_id in ApexExploreOpen.objects.values_list("registration_id", "explore_id"):
        opened[registration_id].add(explore_id)

    progress = {}
    for registration in registrations:
        days = defaultdict(lambda: dict.fromkeys(DAY_KEYS, 0))
        for quiz in quizzes:
            day = days[quiz.date.isoformat()]
            attempt = attempts[registration.user_id].get(quiz.id)
            day["quizzes_total"] += 1
            day["possible"] += attempt.total if attempt else len(quiz.questions)
            if attempt:
                day["quizzes_taken"] += 1
                day["score"] += attempt.score
                day["time_seconds"] += attempt.time_taken_seconds
        for challenge_id, first_day in held.items():
            date, run = runs[registration.user_id].get(challenge_id, (first_day, None))
            day = days[date.isoformat()]
            day["challenge_possible"] += totals[challenge_id]
            if run:
                day["challenge_solved"] += run.solved
                day["challenge_time_seconds"] += run.time_seconds
        assigned = [explore.id for explore in explores if is_assigned(explore, registration)]
        progress[registration.id] = {
            **{key: sum(day[key] for day in days.values()) for key in DAY_KEYS},
            "days": dict(days),
            "explores_opened": len(opened[registration.id].intersection(assigned)),
            "explores_total": len(assigned),
        }
    return progress


def performance_key(stats: dict):
    """Sorts the best first: higher percentage over quizzes and challenges, then less time.

    People with no result yet come last, so their zero seconds do not look fast.
    """
    possible = stats["possible"] + stats["challenge_possible"]
    percent = (stats["score"] + stats["challenge_solved"]) / possible if possible else 0
    has_result = stats["quizzes_taken"] or stats["challenge_solved"]
    return (-percent, not has_result, stats["time_seconds"] + stats["challenge_time_seconds"])
