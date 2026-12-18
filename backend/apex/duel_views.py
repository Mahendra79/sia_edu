"""The Quantum Core duel: pairing two players, keeping the moves, and saving the result.

Players are paired in the order they press Start, never with someone from their own team. The
one with the lower score so far moves first. Both pages play the game from the same seed; the
moves reach the other page through Supabase Realtime, and this server keeps a copy so a page
that reloads or misses a message can catch up. A page asks the server at least every 20 seconds
while it is open: a player gone for two minutes loses the game.
"""

import random
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsActiveAuthenticated, IsAdminUserRole
from apex import quantum_core
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexDuelMatch, ApexRegistration, ApexTeam
from apex.progress import is_unlocked, participant_progress, performance_key
from courses.views import _log_admin_action

# Someone waiting whose page has not asked for this long has gone, and is not paired.
WAIT_FRESH_SECONDS = 12
# A player whose page has been silent this long in a running game loses it.
AWAY_SECONDS = 120
# The duel has no clock, but a run needs a deadline: one that is never reached in a day.
RUN_HOURS = 24
# How many team colours the game page has. Teams take them in order.
COLOR_COUNT = 10


def _seconds_since(moment, now):
    return (now - moment).total_seconds() if moment else None


def _new_run(user, challenge):
    now = timezone.now()
    attempt, _ = ApexChallengeAttempt.objects.get_or_create(
        user=user,
        challenge=challenge,
        is_practice=False,
        defaults={
            "tasks": quantum_core.make_tasks(),
            "started_at": now,
            "task_started_at": now,
            "deadline": now + timedelta(hours=RUN_HOURS),
        },
    )
    return attempt


def _link(attempt, match):
    if attempt is not None and attempt.tasks[0].get("match") != match.id:
        attempt.tasks[0]["match"] = match.id
        attempt.save(update_fields=["tasks"])


def _deal(match):
    match.seed = random.getrandbits(32)
    match.channel = "duel-" + secrets.token_urlsafe(18)
    match.started_at = match.seen0 = match.seen1 = timezone.now()


def computer_game(challenge, user, attempt=None):
    match = ApexDuelMatch(challenge=challenge, player0=user, vs_cpu=True)
    _deal(match)
    match.seen1 = None
    match.save()
    _link(attempt, match)
    return match


def _team_id(user_id):
    return ApexRegistration.objects.filter(user_id=user_id).values_list("team_id", flat=True).first()


def _begin(match, joiner):
    """Pairs `joiner` with the player waiting in `match`. The lower score so far moves first."""
    people = {person.user_id: person for person in ApexRegistration.objects.filter(user_id__in=[match.player0_id, joiner.id])}
    progress = participant_progress(people.values())
    keys = {user_id: performance_key(progress[person.id]) for user_id, person in people.items()}
    waiting = keys.get(match.player0_id)
    joining = keys.get(joiner.id)
    joiner_first = joining > waiting if waiting is not None and joining is not None and joining != waiting else random.random() < 0.5
    if joiner_first:
        match.player1 = match.player0
        match.player0 = joiner
    else:
        match.player1 = joiner
    _deal(match)
    match.save()


def _seek(challenge, user, attempt, mine=None):
    """Joins the longest-waiting player from another team, or waits.

    `mine` is this player's own waiting row. Only a player who arrived later joins it, so two
    players never join each other at the same moment.
    """
    now = timezone.now()
    candidates = ApexDuelMatch.objects.select_for_update(of=("self",), skip_locked=True).filter(
        challenge=challenge,
        player1__isnull=True,
        vs_cpu=False,
        started_at__isnull=True,
        finished_at__isnull=True,
        seen0__gte=now - timedelta(seconds=WAIT_FRESH_SECONDS),
    )
    candidates = candidates.exclude(player0=user)
    team_id = _team_id(user.id)
    if team_id is not None:
        candidates = candidates.exclude(player0__apex_registration__team_id=team_id)
    if mine is not None:
        candidates = candidates.filter(id__lt=mine.id)
    other = candidates.order_by("id").first()
    if other is None:
        if mine is not None:
            return mine
        mine = ApexDuelMatch.objects.create(challenge=challenge, player0=user, seen0=now)
        _link(attempt, mine)
        return mine
    if mine is not None:
        mine.delete()
    _begin(other, user)
    _link(attempt, other)
    return other


def _finish(match, winner, outcome):
    now = timezone.now()
    match.winner = winner
    match.outcome = outcome
    match.finished_at = now
    match.save()
    seconds = max(1, round((now - match.started_at).total_seconds()))
    for seat in (0, 1):
        user_id = match.player0_id if seat == 0 else match.player1_id
        if user_id is None:
            continue
        attempt = (
            ApexChallengeAttempt.objects.select_for_update()
            .filter(user_id=user_id, challenge_id=match.challenge_id, is_practice=False, finished_at__isnull=True)
            .first()
        )
        if attempt is None or attempt.tasks[0].get("match") != match.id:
            continue
        if outcome == ApexDuelMatch.OUTCOME_DISPUTED:
            result = "disputed"
        elif winner is None:
            result = "draw"
        else:
            result = "win" if winner == seat else "loss"
        points = quantum_core.POINTS.get(result, 0)
        attempt.tasks[0].update(
            solved=points > 0,
            points=points,
            seconds=seconds,
            result=result,
            moves=sum(1 for move in match.moves if move[4] == seat),
        )
        attempt.finished_at = now
        attempt.save(update_fields=["tasks", "finished_at"])


def _settle(match):
    """Both pages reported, or one did and the other has gone: decide the result."""
    reports = list(match.reports.values())
    first = reports[0]
    if all(report["winner"] == first["winner"] and report["moves"] == first["moves"] for report in reports):
        winner = first["winner"]
        _finish(match, winner, ApexDuelMatch.OUTCOME_DRAW if winner is None else ApexDuelMatch.OUTCOME_WIN)
    else:
        _finish(match, None, ApexDuelMatch.OUTCOME_DISPUTED)


def _check_away(match, seat, now):
    """The opponent of `seat` has been gone too long: the game ends."""
    if match.finished_at or not match.started_at or match.vs_cpu:
        return
    other = 1 - seat
    away = _seconds_since(match.seen0 if other == 0 else match.seen1, now)
    if away is None or away < AWAY_SECONDS:
        return
    if match.reports:
        _settle(match)
    else:
        _finish(match, seat, ApexDuelMatch.OUTCOME_LEFT)


def close_abandoned(challenge):
    """Ends running games that both players have left, so none stays "playing" for ever.

    The one who went first loses, as when one leaves. Both gone at about the same time: no
    result and no points (the admin can allow a retake).
    """
    now = timezone.now()
    stale = now - timedelta(seconds=AWAY_SECONDS)
    matches = ApexDuelMatch.objects.select_for_update(skip_locked=True).filter(
        challenge=challenge, vs_cpu=False, started_at__isnull=False, finished_at__isnull=True, seen0__lt=stale, seen1__lt=stale
    )
    for match in matches:
        if match.reports:
            _settle(match)
        elif abs((match.seen0 - match.seen1).total_seconds()) >= AWAY_SECONDS:
            _finish(match, 0 if match.seen0 > match.seen1 else 1, ApexDuelMatch.OUTCOME_LEFT)
        else:
            _finish(match, None, ApexDuelMatch.OUTCOME_DISPUTED)


def _person(user, team_ids):
    registration = getattr(user, "apex_registration", None)
    team = registration.team if registration else None
    return {
        "name": registration.full_name if registration else (user.name or user.username),
        "team": team.name if team else "",
        "color": team_ids.index(team.id) % COLOR_COUNT if team and team.id in team_ids else COLOR_COUNT - 1,
    }


def _players(match):
    team_ids = list(ApexTeam.objects.values_list("id", flat=True))
    players = [_person(match.player0, team_ids)]
    if match.vs_cpu:
        players.append({"name": "Computer", "team": "", "color": (players[0]["color"] + 1) % COLOR_COUNT})
    elif match.player1_id:
        players.append(_person(match.player1, team_ids))
        if players[1]["color"] == players[0]["color"]:
            players[1]["color"] = (players[0]["color"] + 1) % COLOR_COUNT
    return players


def _result(match, seat):
    if match.outcome == ApexDuelMatch.OUTCOME_DISPUTED:
        result = "disputed"
    elif match.winner is None:
        result = "draw"
    else:
        result = "win" if match.winner == seat else "loss"
    return {
        "result": result,
        "outcome": match.outcome,
        "winner": match.winner,
        "points": quantum_core.POINTS.get(result, 0),
        "possible": quantum_core.TASK_COUNT,
        "seconds": round((match.finished_at - match.started_at).total_seconds()),
        "moves": [sum(1 for move in match.moves if move[4] == side) for side in (0, 1)],
    }


def duel_state(match, user, since=0, is_preview=False) -> dict:
    """What the game page needs. The moves after the first `since` it already has."""
    now = timezone.now()
    if match is None:
        return {"status": "none", "is_preview": is_preview}
    seat = match.seat_of(user.id)
    if match.finished_at:
        state = "finished"
    elif match.started_at:
        state = "playing"
    else:
        state = "waiting"
    since = since if type(since) is int and 0 <= since <= len(match.moves) else 0
    payload = {
        "status": state,
        "match": match.id,
        "seat": seat,
        "vs_cpu": match.vs_cpu,
        "is_preview": is_preview,
        "players": _players(match),
        "seed": match.seed,
        "channel": match.channel,
        "since": since,
        "moves": match.moves[since:],
        "total_moves": len(match.moves),
        "waiting_seconds": _seconds_since(match.created_at, now) if state == "waiting" else None,
        "opponent_away": None,
        "away_limit": AWAY_SECONDS,
        "realtime": None,
    }
    if state == "playing" and not match.vs_cpu:
        payload["opponent_away"] = _seconds_since(match.seen1 if seat == 0 else match.seen0, now)
        if settings.APEX_REALTIME_URL and settings.APEX_REALTIME_KEY:
            payload["realtime"] = {"url": settings.APEX_REALTIME_URL, "key": settings.APEX_REALTIME_KEY}
    if state == "finished":
        payload["result"] = _result(match, seat)
    return payload


class DuelView(APIView):
    """Everything a duel page does: start, keep in touch, send a move, report the result."""

    permission_classes = [IsActiveAuthenticated]

    def post(self, request, challenge_id):
        challenge = get_object_or_404(ApexChallenge, id=challenge_id, kind=quantum_core.KIND)
        user = request.user
        registration = ApexRegistration.objects.filter(user=user).first()
        # An admin who is not registered is only trying it out, against the computer.
        is_preview = registration is None and user.is_admin
        action = request.data.get("action")
        with transaction.atomic():
            # The game row is locked before the run: ending a game writes both players' runs, and
            # the other player's request must not be holding its run while it waits for the game.
            attempt = ApexChallengeAttempt.objects.filter(user=user, challenge=challenge, is_practice=False).first()
            linked = self._match(challenge, user, attempt, is_preview)
            if linked is not None:
                ApexDuelMatch.objects.select_for_update().filter(id=linked.id).first()
            if attempt is not None:
                attempt = ApexChallengeAttempt.objects.select_for_update().filter(id=attempt.id).first()
            if registration is None and not is_preview:
                return Response({"detail": "Register for the program first."}, status=status.HTTP_403_FORBIDDEN)
            if attempt is None and not is_preview and not (action == "start" and is_unlocked(challenge)):
                if not is_unlocked(challenge):
                    return Response({"detail": "This challenge is locked."}, status=status.HTTP_403_FORBIDDEN)
                return Response({**duel_state(None, user), "computer_mode": challenge.vs_computer})
            if action == "start":
                close_abandoned(challenge)
            match = self._match(challenge, user, attempt, is_preview)
            if action == "start":
                if is_preview and (match is None or match.finished_at):
                    match = computer_game(challenge, user)
                elif attempt is None:
                    attempt = _new_run(user, challenge)
                if match is None and attempt is not None and attempt.finished_at is None:
                    match = (
                        computer_game(challenge, user, attempt) if challenge.vs_computer else _seek(challenge, user, attempt)
                    )
            if match is None:
                return Response({**duel_state(None, user, is_preview=is_preview), "computer_mode": challenge.vs_computer})
            match = ApexDuelMatch.objects.select_for_update(of=("self",)).select_related(
                "player0__apex_registration__team", "player1__apex_registration__team"
            ).get(id=match.id)
            match = self._act(match, user, attempt, action, request.data)
            return Response(duel_state(match, user, request.data.get("since", 0), is_preview))

    @staticmethod
    def _match(challenge, user, attempt, is_preview):
        if is_preview:
            return ApexDuelMatch.objects.filter(challenge=challenge, player0=user, vs_cpu=True).order_by("-id").first()
        match_id = attempt.tasks[0].get("match") if attempt else None
        return ApexDuelMatch.objects.filter(id=match_id).first() if match_id else None

    @staticmethod
    def _act(match, user, attempt, action, data):
        now = timezone.now()
        seat = match.seat_of(user.id)
        if match.finished_at is None:
            setattr(match, "seen0" if seat == 0 else "seen1", now)
            match.save(update_fields=["seen0" if seat == 0 else "seen1"])
        if match.started_at is None and match.finished_at is None:
            # Switched to computer games while this player waited: start one now.
            if match.challenge.vs_computer:
                match.delete()
                return computer_game(match.challenge, user, attempt)
            # Still waiting: look again for someone who arrived earlier.
            return _seek(match.challenge, user, attempt, mine=match)
        if match.finished_at:
            return match
        if action == "move":
            move = quantum_core.clean_move(data.get("move"))
            side = data.get("side") if match.vs_cpu else seat
            if move and side in (0, 1) and data.get("n") == len(match.moves):
                match.moves.append([*move, side])
                match.save(update_fields=["moves"])
        elif action == "report":
            winner = data.get("winner")
            moves = data.get("moves")
            if winner in (0, 1, None) and type(moves) is int:
                match.reports[str(seat)] = {"winner": winner, "moves": moves, "reason": str(data.get("reason", ""))[:20]}
                match.save(update_fields=["reports"])
                if match.vs_cpu or len(match.reports) == 2:
                    _settle(match)
        _check_away(match, seat, now)
        return match


def _side_result(match, seat):
    if not match.finished_at:
        return "playing" if match.started_at else "waiting"
    if match.outcome == ApexDuelMatch.OUTCOME_DISPUTED:
        return "disputed"
    if match.winner is None:
        return "draw"
    if match.winner == seat:
        return "won (opponent left)" if match.outcome == ApexDuelMatch.OUTCOME_LEFT else "won"
    return "lost (left the game)" if match.outcome == ApexDuelMatch.OUTCOME_LEFT else "lost"


def admin_duel_rows(challenge, attempts) -> dict:
    """For each attempt id: who it was played against and how it went."""
    ids = [attempt.tasks[0].get("match") for attempt in attempts]
    matches = ApexDuelMatch.objects.filter(id__in=[match_id for match_id in ids if match_id]).select_related(
        "player0__apex_registration__team", "player1__apex_registration__team"
    )
    matches = {match.id: match for match in matches}
    rows = {}
    for attempt in attempts:
        match = matches.get(attempt.tasks[0].get("match"))
        if match is None:
            rows[attempt.id] = {"duel": {"status": "waiting", "result": "not paired", "opponent": "", "opponent_team": ""}}
            continue
        seat = match.seat_of(attempt.user_id)
        players = _players(match)
        opponent = players[1 - seat] if len(players) > 1 else {"name": "", "team": ""}
        end = match.finished_at or timezone.now()
        rows[attempt.id] = {
            "duel": {
                "status": "finished" if match.finished_at else "playing" if match.started_at else "waiting",
                "result": _side_result(match, seat),
                "opponent": opponent["name"],
                "opponent_team": opponent["team"],
                "vs_cpu": match.vs_cpu,
                "moved_first": seat == 0,
                "moves": sum(1 for move in match.moves if move[4] == seat),
                "total_moves": len(match.moves),
                "game_seconds": round((end - match.started_at).total_seconds()) if match.started_at else 0,
                "played_at": match.started_at,
                "online": _seconds_since(match.seen0 if seat == 0 else match.seen1, timezone.now()) is not None
                and _seconds_since(match.seen0 if seat == 0 else match.seen1, timezone.now()) < WAIT_FRESH_SECONDS * 3,
            }
        }
    return rows


class AdminDuelComputerView(APIView):
    """Lets someone who is waiting, with no one left to play, play against the computer."""

    permission_classes = [IsAdminUserRole]

    @transaction.atomic
    def post(self, request, attempt_id):
        attempt = get_object_or_404(
            ApexChallengeAttempt.objects.select_for_update().select_related("challenge"),
            id=attempt_id,
            challenge__kind=quantum_core.KIND,
        )
        if attempt.finished_at:
            return Response(
                {"detail": "This game is over. Use Allow retake first."}, status=status.HTTP_400_BAD_REQUEST
            )
        match = ApexDuelMatch.objects.select_for_update().filter(id=attempt.tasks[0].get("match")).first()
        if match and match.started_at:
            return Response({"detail": "They are already playing."}, status=status.HTTP_400_BAD_REQUEST)
        if match:
            match.delete()
        computer_game(attempt.challenge, attempt.user, attempt)
        _log_admin_action(request.user, "apex_duel_vs_computer", "ApexChallengeAttempt", str(attempt_id), "")
        return Response(status=status.HTTP_204_NO_CONTENT)

