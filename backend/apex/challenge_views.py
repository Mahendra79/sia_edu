from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsActiveAuthenticated, IsAdminUserRole
from apex import qubit_target
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexRegistration
from courses.views import _log_admin_action


def challenge_card(challenge, attempt, is_preview=False) -> dict:
    playable = challenge.kind == qubit_target.KIND
    # Whoever has started keeps their run and result, even if it is locked again.
    available = challenge.is_active or attempt is not None or is_preview
    return {
        "id": challenge.id,
        "title": challenge.title,
        # What it is about stays hidden until it is unlocked.
        "description": challenge.description if available else "",
        "available": available,
        "playable": playable,
        "duration_minutes": challenge.duration_minutes if playable else None,
        "task_count": qubit_target.TASK_COUNT if playable else None,
        "attempt": {
            "finished": attempt.finished_at is not None,
            "solved": attempt.solved,
            "total": len(attempt.tasks),
            "time_seconds": attempt.time_seconds,
        }
        if attempt
        else None,
    }


def _attempt_payload(attempt) -> dict:
    """Attempt as the participant sees it. Never includes the gates that solve a task."""
    payload = {
        "id": attempt.id,
        "finished": attempt.finished_at is not None,
        "solved": attempt.solved,
        "total": len(attempt.tasks),
        "time_seconds": attempt.time_seconds,
    }
    if attempt.finished_at:
        payload["tasks"] = [{"solved": task["solved"], "seconds": task["seconds"]} for task in attempt.tasks]
        return payload
    now = timezone.now()
    task = attempt.tasks[attempt.current]
    level = qubit_target.LEVELS[task["level"]]
    # Sent as durations, not times, so a wrong clock on the participant's device cannot matter.
    payload["remaining_seconds"] = max(0.0, (attempt.deadline - now).total_seconds())
    payload["task"] = {
        "number": attempt.current + 1,
        "start": task["start"],
        "target": task["target"],
        "show_target": level["show"],
        "note": level["note"],
        "solved": task["solved"],
        "gates": task["gates"],
        "best": len(task["path"]) if task["solved"] else None,
        "seconds": task["seconds"] if task["solved"] else (now - attempt.task_started_at).total_seconds(),
    }
    return payload


class ChallengeView(APIView):
    permission_classes = [IsActiveAuthenticated]

    def _load(self, request, challenge_id):
        challenge = get_object_or_404(ApexChallenge, id=challenge_id, kind=qubit_target.KIND)
        attempt = ApexChallengeAttempt.objects.filter(user=request.user, challenge=challenge).first()
        if attempt:
            attempt.close_if_expired()
        registration = ApexRegistration.objects.filter(user=request.user).first()
        # An admin who is not registered is only trying it out, as often as they like.
        is_preview = registration is None and request.user.is_admin
        allowed = bool(attempt) or is_preview or bool(registration and challenge.is_active)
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
        if attempt and attempt.finished_at and is_preview:
            attempt.delete()
            attempt = None
        if attempt is None:
            tasks = qubit_target.make_tasks()
            now = timezone.now()
            attempt, _ = ApexChallengeAttempt.objects.get_or_create(
                user=request.user,
                challenge=challenge,
                defaults={
                    "tasks": tasks,
                    "started_at": now,
                    "task_started_at": now,
                    "deadline": now + timedelta(minutes=challenge.duration_minutes),
                },
            )
        return Response(_attempt_payload(attempt))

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
            ApexChallengeAttempt.objects.select_for_update(), id=attempt_id, user=request.user
        )
        attempt.close_if_expired()
        action = request.data.get("action")
        # A repeated or late request names a task that is already over, and changes nothing.
        is_current = request.data.get("task") == attempt.current + 1
        if attempt.finished_at is None:
            if action == "finish":
                attempt.finish()
            elif action == "solve" and is_current:
                if not attempt.tasks[attempt.current]["solved"]:
                    gates = request.data.get("gates")
                    if not qubit_target.is_solved(attempt.tasks[attempt.current], gates):
                        return Response(
                            {"detail": "The qubit is not on the target."}, status=status.HTTP_400_BAD_REQUEST
                        )
                    attempt.solve(gates)
            elif action == "next" and is_current:
                attempt.go_next()
        return Response(_attempt_payload(attempt))


class AdminChallengeResultsView(APIView):
    permission_classes = [IsAdminUserRole]

    def get(self, request, challenge_id):
        challenge = get_object_or_404(ApexChallenge, id=challenge_id)
        rows = []
        attempts = challenge.attempts.filter(user__apex_registration__isnull=False)
        for attempt in attempts.select_related("user__apex_registration__team"):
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
                    "total": len(attempt.tasks),
                    "time_seconds": attempt.time_seconds,
                    "started_at": attempt.started_at,
                    # Everyone plays in a different order, so list the tasks by level to compare them.
                    "tasks": [
                        {"solved": task["solved"], "seconds": task["seconds"]}
                        for task in sorted(attempt.tasks, key=lambda task: task["level"])
                    ],
                }
            )
        rows.sort(key=lambda row: (-row["solved"], row["time_seconds"], row["full_name"].lower()))
        return Response(rows)


class AdminChallengeAttemptView(APIView):
    permission_classes = [IsAdminUserRole]

    def delete(self, request, attempt_id):
        """Removing an attempt lets the participant take the challenge again."""
        attempt = get_object_or_404(ApexChallengeAttempt, id=attempt_id)
        _log_admin_action(
            request.user, "reset_apex_challenge", "ApexChallengeAttempt", str(attempt_id), f"user={attempt.user_id}"
        )
        attempt.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
