from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsActiveAuthenticated, IsAdminUserRole
from apex import hidden_qubit, phase_run, quantum_core, qubit_target
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexRegistration
from apex.duel_views import admin_duel_rows, close_abandoned
from apex.permissions import IsAdminOrMonitor
from apex.progress import is_unlocked
from courses.views import _log_admin_action

# The kinds that can be played. Each module makes its own tasks.
# Opening a running challenge again means its page was closed or reloaded, which counts as
# leaving. Right after the start it is more likely a repeat of a request that got lost.
REPEATED_START_SECONDS = 10
GAMES = {game.KIND: game for game in (qubit_target, hidden_qubit, phase_run, quantum_core)}
# The games with their own page, which show part points and review each task at the end.
OWN_PAGE = {game.KIND: game for game in (hidden_qubit, phase_run)}


def challenge_card(challenge, attempt, is_preview=False) -> dict:
    game = GAMES.get(challenge.kind)
    # Whoever has started keeps their run and result, even if it is locked again.
    available = is_unlocked(challenge) or attempt is not None or is_preview
    return {
        "id": challenge.id,
        "title": challenge.title,
        "kind": challenge.kind,
        "date": challenge.date,
        # What it is about stays hidden until it is unlocked.
        "description": challenge.description if available else "",
        "available": available,
        "playable": game is not None,
        "duration_minutes": challenge.duration_minutes if game else None,
        "unlimited_tries": challenge.unlimited_tries,
        "task_count": game.TASK_COUNT if game else None,
        "attempt": {
            "finished": attempt.finished_at is not None,
            "solved": attempt.solved,
            "total": attempt.possible,
            "time_seconds": attempt.time_seconds,
        }
        if attempt
        else None,
    }


def _attempt_payload(attempt) -> dict:
    """Attempt as the participant sees it. Never includes the answer to a task still being played."""
    game = OWN_PAGE.get(attempt.challenge.kind)
    payload = {
        "id": attempt.id,
        "finished": attempt.finished_at is not None,
        "solved": attempt.solved,
        "total": attempt.possible,
        "time_seconds": attempt.time_seconds,
        "leave_count": attempt.leave_count,
        "max_leaves": attempt.MAX_LEAVES,
        "practice": attempt.is_practice,
    }
    if attempt.challenge.kind == quantum_core.KIND:
        # The duel page asks its own endpoint for the game.
        return payload
    if attempt.finished_at:
        payload["can_play_again"] = can_practice(attempt.challenge, attempt.user_id)
        payload["tasks"] = [
            {**_task_result(task), **(game.review(task) if game else {})} for task in attempt.tasks
        ]
        return payload
    now = timezone.now()
    task = attempt.tasks[attempt.current]
    # Sent as durations, not times, so a wrong clock on the participant's device cannot matter.
    payload["remaining_seconds"] = max(0.0, (attempt.deadline - now).total_seconds())
    payload["task"] = {
        "number": attempt.current + 1,
        "solved": task["solved"],
        "seconds": task["seconds"] or (now - attempt.task_started_at).total_seconds(),
        **(game.public_task(task) if game else _target_task(task)),
    }
    if game:
        # Points of the cases played so far, for the progress bar.
        payload["done"] = [task["points"] for task in attempt.tasks[: attempt.current]]
    if game is phase_run:
        # Every room, so the page moves from one to the next without waiting for the server.
        payload["rooms"] = [phase_run.public_task(task) for task in attempt.tasks]
    return payload


def can_practice(challenge, user_id) -> bool:
    """Whether a participant whose run is over may play again, without saving."""
    return (
        challenge.unlimited_tries
        and is_unlocked(challenge)
        and ApexRegistration.objects.filter(user_id=user_id).exists()
    )


def _task_result(task) -> dict:
    return {"solved": task["solved"], "points": task.get("points", int(task["solved"])), "seconds": task["seconds"]}


def _target_task(task) -> dict:
    level = qubit_target.LEVELS[task["level"]]
    return {
        "start": task["start"],
        "target": task["target"],
        "show_target": level["show"],
        "note": level["note"],
        "gates": task["gates"],
        "best": len(task["path"]) if task["solved"] else None,
    }


class ChallengeView(APIView):
    permission_classes = [IsActiveAuthenticated]

    def _load(self, request, challenge_id):
        challenge = get_object_or_404(ApexChallenge, id=challenge_id, kind__in=GAMES)
        attempts = ApexChallengeAttempt.objects.select_related("challenge")
        attempt = attempts.filter(user=request.user, challenge=challenge, is_practice=False).first()
        if attempt:
            attempt.close_if_expired()
        registration = ApexRegistration.objects.filter(user=request.user).first()
        # An admin who is not registered is only trying it out, as often as they like.
        is_preview = registration is None and request.user.is_admin
        allowed = bool(attempt) or is_preview or bool(registration and is_unlocked(challenge))
        return challenge, attempt, is_preview, allowed

    def get(self, request, challenge_id):
        challenge, attempt, is_preview, allowed = self._load(request, challenge_id)
        if not allowed:
            return self._locked()
        return Response(
            {
                "challenge": challenge_card(challenge, attempt, is_preview),
                "is_preview": is_preview,
                "attempt": _attempt_payload(attempt) if attempt else None,
            }
        )

    def post(self, request, challenge_id):
        """Start the challenge, or return the attempt already there."""
        challenge, attempt, is_preview, allowed = self._load(request, challenge_id)
        if not allowed:
            return self._locked()
        if challenge.kind == quantum_core.KIND:
            return Response({"detail": "Open the duel page to play."}, status=status.HTTP_400_BAD_REQUEST)
        if attempt and attempt.finished_at and is_preview:
            attempt.delete()
            attempt = None
        if attempt and attempt.finished_at and can_practice(challenge, request.user.id):
            # The run that counts is kept; this one is practice.
            attempt = self._practice(request.user, challenge)
        elif attempt is None:
            tasks = GAMES[challenge.kind].make_tasks()
            now = timezone.now()
            attempt, _ = ApexChallengeAttempt.objects.get_or_create(
                user=request.user,
                challenge=challenge,
                is_practice=False,
                defaults={
                    "tasks": tasks,
                    "started_at": now,
                    "task_started_at": now,
                    "deadline": now + timedelta(minutes=challenge.duration_minutes),
                },
            )
        elif attempt.finished_at is None:
            if timezone.now() - attempt.started_at > timedelta(seconds=REPEATED_START_SECONDS):
                attempt.record_leave(attempt.leave_count + 1)
        return Response(_attempt_payload(attempt))

    @staticmethod
    def _practice(user, challenge):
        """The practice run to play: the one still running, or a new one."""
        attempt = ApexChallengeAttempt.objects.filter(user=user, challenge=challenge, is_practice=True).first()
        if attempt:
            attempt.close_if_expired()
            if attempt.finished_at is None:
                if timezone.now() - attempt.started_at > timedelta(seconds=REPEATED_START_SECONDS):
                    attempt.record_leave(attempt.leave_count + 1)
                return attempt
            attempt.delete()
        now = timezone.now()
        attempt, _ = ApexChallengeAttempt.objects.get_or_create(
            user=user,
            challenge=challenge,
            is_practice=True,
            defaults={
                "tasks": GAMES[challenge.kind].make_tasks(),
                "started_at": now,
                "task_started_at": now,
                "deadline": now + timedelta(minutes=challenge.duration_minutes),
            },
        )
        return attempt

    @staticmethod
    def _locked():
        return Response(
            {"detail": "This challenge is locked."}, status=status.HTTP_403_FORBIDDEN
        )


class ChallengeAttemptView(APIView):
    """One move in a running challenge: solve the current task, go to the next one, or finish."""

    permission_classes = [IsActiveAuthenticated]

    @transaction.atomic
    def post(self, request, attempt_id):
        attempt = get_object_or_404(
            ApexChallengeAttempt.objects.select_for_update(of=("self",)).select_related("challenge"),
            id=attempt_id,
            user=request.user,
        )
        attempt.close_if_expired()
        action = request.data.get("action")
        # A repeated or late request names a task that is already over, and changes nothing.
        is_current = request.data.get("task") == attempt.current + 1
        if attempt.finished_at is None:
            if action == "finish":
                attempt.finish()
            elif action == "leave":
                attempt.record_leave(request.data.get("leave_count"))
            elif attempt.challenge.kind == hidden_qubit.KIND:
                if is_current:
                    self._play_hidden_qubit(attempt, action, request.data.get("choice"))
            elif attempt.challenge.kind == phase_run.KIND:
                if is_current:
                    return self._play_phase_run(attempt, action, request.data.get("moves"))
            elif action == "solve" and is_current:
                if not attempt.tasks[attempt.current]["solved"]:
                    gates = request.data.get("gates")
                    if not qubit_target.is_solved(attempt.tasks[attempt.current], gates):
                        return Response(
                            {"detail": "The qubit is not on the target."}, status=status.HTTP_400_BAD_REQUEST
                        )
                    attempt.complete(solved=True, gates=gates)
            elif action == "next" and is_current:
                attempt.go_next()
        return Response(_attempt_payload(attempt))

    @staticmethod
    def _play_phase_run(attempt, action, moves):
        """A room is over: the moves that reached its exit, or no moves if it was skipped.

        The page sends the rooms one after another in the background, while the player is
        already in the next one. A route that does not reach the exit counts as skipped, so a
        bad request cannot stop the rooms after it from being saved.
        """
        if action == "room":
            if moves is not None and phase_run.solve(attempt.tasks[attempt.current], moves):
                attempt.complete()
            if attempt.finished_at is None:
                attempt.go_next()
        return Response(_attempt_payload(attempt))

    @staticmethod
    def _play_hidden_qubit(attempt, action, choice):
        task = attempt.tasks[attempt.current]
        if action == "guess" and hidden_qubit.guess(task, choice):
            if task["closed"]:
                attempt.complete()
            else:
                attempt.save(update_fields=["tasks"])
        elif action == "next" and task["closed"]:
            attempt.go_next()


class AdminChallengeResultsView(APIView):
    permission_classes = [IsAdminOrMonitor]

    def get(self, request, challenge_id):
        challenge = get_object_or_404(ApexChallenge, id=challenge_id)
        rows = []
        # Games both players left end here, so their rows show a result.
        if challenge.kind == quantum_core.KIND:
            with transaction.atomic():
                close_abandoned(challenge)
        attempts = list(
            challenge.attempts.filter(user__apex_registration__isnull=False, is_practice=False).select_related(
                "user__apex_registration__team"
            )
        )
        duels = admin_duel_rows(challenge, attempts) if challenge.kind == quantum_core.KIND else {}
        for attempt in attempts:
            attempt.close_if_expired()
            registration = attempt.user.apex_registration
            rows.append(
                {
                    "id": attempt.id,
                    "full_name": registration.full_name,
                    "organization": registration.organization,
                    "team": registration.team.name if registration.team else "",
                    "finished": attempt.finished_at is not None,
                    "solved": attempt.solved,
                    "total": attempt.possible,
                    "time_seconds": attempt.time_seconds,
                    "started_at": attempt.started_at,
                    **duels.get(attempt.id, {}),
                    # Everyone plays in a different order, so list the tasks by level to compare them.
                    "tasks": [
                        _task_result(task) for task in sorted(attempt.tasks, key=lambda task: task["level"])
                    ],
                }
            )
        rows.sort(key=lambda row: (-row["solved"], row["time_seconds"], row["full_name"].lower()))
        return Response(rows)


class AdminChallengeAttemptView(APIView):
    permission_classes = [IsAdminUserRole]

    def delete(self, request, attempt_id):
        """Removing an attempt lets the participant take the challenge again.

        Their practice run goes too, so the next run is the one that counts and replaces the score.
        """
        attempt = get_object_or_404(ApexChallengeAttempt, id=attempt_id)
        _log_admin_action(
            request.user, "reset_apex_challenge", "ApexChallengeAttempt", str(attempt_id), f"user={attempt.user_id}"
        )
        ApexChallengeAttempt.objects.filter(user_id=attempt.user_id, challenge_id=attempt.challenge_id).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
