import os
from datetime import UTC, datetime, timedelta

from django.core import signing
from django.core.signing import BadSignature, TimestampSigner
from django.db import IntegrityError, transaction
from django.db.models import Count
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsActiveAuthenticated, IsAdminUserRole
from apex.models import (
    ApexActivity,
    ApexActivityChunk,
    ApexProgram,
    ApexQuiz,
    ApexQuizAttempt,
    ApexRegistration,
    ApexResearchIdea,
)
from apex.content import shared_content
from apex.permissions import IsAdminOrMonitor
from apex.progress import explore_day, today as _today
from apex.serializers import (
    ApexActivityAdminSerializer,
    ApexProgramSerializer,
    ApexQuizAdminSerializer,
    ApexRegistrationSerializer,
)
from apex.team_views import team_sections
from courses.views import _log_admin_action

FILE_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 12
REPEATED_START_SECONDS = 10
CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ipynb": "application/x-ipynb+json",
}
_file_signer = TimestampSigner(salt="apex-activity-file")


REGISTRATION_CLOSED = "Registrations are closed right now. Please check back later."


class IsApexParticipant(BasePermission):
    """Registered participants, plus admins so they can check what participants see."""

    message = "Register for the program first."

    def has_permission(self, request, view):
        if not IsActiveAuthenticated().has_permission(request, view):
            return False
        # Kept on the request, so the views do not look it up again.
        request.apex_registration = ApexRegistration.objects.select_related("team").filter(user=request.user).first()
        return request.user.is_admin or request.apex_registration is not None


def _quiz_card(quiz, attempt, today, is_admin):
    summary = None
    if attempt:
        submitted = attempt.submitted_at is not None
        summary = {"submitted": submitted, "score": attempt.score if submitted else None, "total": attempt.total}
    return {
        "id": quiz.id,
        "title": quiz.title,
        "date": quiz.date,
        "duration_minutes": quiz.duration_minutes,
        "question_count": quiz.question_count,
        # Open from its day on, so someone who missed it can still take it.
        "can_start": quiz.date <= today or is_admin,
        "attempt": summary,
        "show_answers": quiz.show_answers,
    }


def _activity_card(activity, request):
    file_url = ""
    if activity.file_name:
        token = _file_signer.sign(str(activity.id))
        file_url = request.build_absolute_uri(f"{reverse('apex-activity-file', args=[activity.id])}?token={token}")
    return {
        "id": activity.id,
        "title": activity.title,
        "description": activity.description,
        "kind": activity.kind,
        "url": activity.link or file_url,
        "file_name": activity.file_name,
        "file_size": activity.file_size,
    }


def _attempt_payload(attempt, show_answers=None):
    """Attempt as the participant sees it. The correct options are included only
    after submitting, and only when the admin shows the answers of this quiz."""
    if show_answers is None:
        show_answers = attempt.quiz.show_answers
    submitted = attempt.submitted_at is not None
    payload = {
        "id": attempt.id,
        "submitted": submitted,
        "total": attempt.total,
        "answers": attempt.answers,
        "leave_count": attempt.leave_count,
        "max_leaves": attempt.MAX_LEAVES,
    }
    if submitted:
        payload.update(
            score=attempt.score,
            answered=len(attempt.answers),
            time_taken_seconds=attempt.time_taken_seconds,
        )
        if show_answers:
            payload["review"] = [
                {
                    "text": question["text"],
                    "options": question["options"],
                    "correct": question["correct"],
                    "chosen": attempt.answers.get(str(index)),
                }
                for index, question in enumerate(attempt.questions)
            ]
    else:
        payload.update(
            questions=[{"text": q["text"], "options": q["options"]} for q in attempt.questions],
            # Sent as a duration, not a time, so a wrong clock on the participant's device cannot matter.
            remaining_seconds=max(0.0, (attempt.deadline - timezone.now()).total_seconds()),
        )
    return payload


def _clean_answers(raw, questions):
    if not isinstance(raw, dict):
        return None
    cleaned = {}
    for index, question in enumerate(questions):
        choice = raw.get(str(index))
        if type(choice) is int and 0 <= choice < len(question["options"]):
            cleaned[str(index)] = choice
    return cleaned


class ProgramView(APIView):
    permission_classes = [AllowAny]
    # A whole classroom opens this page from one Wi-Fi address at the same moment.
    throttle_classes = []

    def get(self, request):
        registered = request.user.is_authenticated and ApexRegistration.objects.filter(user=request.user).exists()
        return Response(
            {**ApexProgramSerializer(shared_content().program).data, "today": _today(), "is_registered": registered}
        )


class RegisterView(APIView):
    permission_classes = [IsActiveAuthenticated]

    def post(self, request):
        if not ApexProgram.load().registration_open:
            return Response({"detail": REGISTRATION_CLOSED}, status=status.HTTP_400_BAD_REQUEST)
        serializer = ApexRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        already_registered = Response({"detail": "You are already registered."}, status=status.HTTP_409_CONFLICT)
        if ApexRegistration.objects.filter(user=request.user).exists():
            return already_registered
        try:
            with transaction.atomic():
                serializer.save(user=request.user)
        except IntegrityError:
            return already_registered
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PortalView(APIView):
    permission_classes = [IsApexParticipant]

    def get(self, request):
        # Imported here: the capstone views use IsApexParticipant from this module.
        from apex.capstone_views import capstone_summary

        today = _today()
        content = shared_content()
        program = content.program
        is_admin = request.user.is_admin
        registration = request.apex_registration

        # Material prepared for a later day stays hidden until that day.
        quizzes = [quiz for quiz in content.quizzes if quiz.date <= today]
        activities = [activity for activity in content.activities if activity.date <= today]
        own_attempts = ApexQuizAttempt.objects.filter(user=request.user).defer("questions", "answers")
        attempts = {attempt.quiz_id: attempt for attempt in own_attempts}
        for attempt in attempts.values():
            attempt.close_if_expired()

        dates = {item.date for item in [*quizzes, *activities]}
        if program.start_date:
            end = program.end_date or program.start_date
            dates.update(program.start_date + timedelta(days=n) for n in range((end - program.start_date).days + 1))
        # Dated explores and challenges show under their day, so that day is listed too.
        dates.update(day for day in map(explore_day, content.explores) if day and day <= today)
        dates.update(challenge.date for challenge in content.challenges if challenge.date and challenge.date <= today)
        if not dates:
            dates.add(today)

        days = [
            {
                "date": date,
                "quizzes": [_quiz_card(q, attempts.get(q.id), today, is_admin) for q in quizzes if q.date == date],
                "activities": [_activity_card(a, request) for a in activities if a.date == date],
            }
            for date in sorted(dates)
        ]
        return Response(
            {
                "program": ApexProgramSerializer(program).data,
                "participant_name": registration.full_name if registration else request.user.name,
                "today": today,
                "days": days,
                "capstone": capstone_summary(registration, is_admin),
                "research_idea_submitted": ApexResearchIdea.objects.filter(user=request.user).exists(),
                **team_sections(registration, request, content),
            }
        )


class QuizView(APIView):
    permission_classes = [IsApexParticipant]

    @staticmethod
    def _get_quiz(quiz_id):
        return get_object_or_404(ApexQuiz, id=quiz_id, is_published=True, date__lte=_today())

    def get(self, request, quiz_id):
        quiz = self._get_quiz(quiz_id)
        attempt = ApexQuizAttempt.objects.filter(user=request.user, quiz=quiz).first()
        if attempt:
            attempt.close_if_expired()
        return Response(
            {
                **_quiz_card(quiz, attempt, _today(), request.user.is_admin),
                "result": _attempt_payload(attempt) if attempt and attempt.submitted_at else None,
            }
        )

    def post(self, request, quiz_id):
        """Start the quiz, or return the attempt already running."""
        quiz = self._get_quiz(quiz_id)
        attempt = ApexQuizAttempt.objects.filter(user=request.user, quiz=quiz).first()
        if attempt is None:
            if quiz.date > _today() and not request.user.is_admin:
                return Response({"detail": "This quiz is not open yet."}, status=status.HTTP_400_BAD_REQUEST)
            now = timezone.now()
            attempt, created = ApexQuizAttempt.objects.get_or_create(
                user=request.user,
                quiz=quiz,
                defaults={
                    "questions": quiz.questions_for_attempt(),
                    "total": len(quiz.questions),
                    "started_at": now,
                    "deadline": now + timedelta(minutes=quiz.duration_minutes),
                },
            )
        else:
            created = False
        attempt.close_if_expired()
        # Coming back to a running quiz means its page was closed or reloaded, which counts as
        # leaving. Right after the start it is more likely a repeat of a request that got lost.
        is_return = timezone.now() - attempt.started_at > timedelta(seconds=REPEATED_START_SECONDS)
        if not created and attempt.submitted_at is None and is_return:
            attempt.leave_count += 1
            if attempt.leave_count >= attempt.MAX_LEAVES:
                attempt.finish()
            else:
                attempt.save(update_fields=["leave_count"])
        return Response(_attempt_payload(attempt))


class AttemptView(APIView):
    """PUT saves answers while the quiz runs, POST saves and submits."""

    permission_classes = [IsActiveAuthenticated]

    def _update(self, request, attempt_id, submit):
        with transaction.atomic():
            attempt = get_object_or_404(
                ApexQuizAttempt.objects.select_for_update(), id=attempt_id, user=request.user
            )
            if attempt.accepts_answers:
                answers = _clean_answers(request.data.get("answers"), attempt.questions)
                if answers is not None:
                    attempt.answers = answers
                # The page sends its total, not "one more", so a repeated request changes nothing.
                leaves = request.data.get("leave_count")
                if type(leaves) is int:
                    attempt.leave_count = max(attempt.leave_count, min(leaves, attempt.MAX_LEAVES))
                if submit or attempt.leave_count >= attempt.MAX_LEAVES:
                    attempt.finish()
                else:
                    attempt.save(update_fields=["answers", "leave_count"])
            else:
                attempt.close_if_expired()
        return attempt

    def put(self, request, attempt_id):
        return Response({"submitted": self._update(request, attempt_id, submit=False).submitted_at is not None})

    def post(self, request, attempt_id):
        return Response(_attempt_payload(self._update(request, attempt_id, submit=True)))


class ActivityFileView(APIView):
    """Streams an uploaded file. Opened as a plain link, so access comes from the signed
    token handed out with the activity list instead of a login header."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request, activity_id):
        try:
            signed_id = _file_signer.unsign(request.query_params.get("token", ""), max_age=FILE_TOKEN_MAX_AGE_SECONDS)
        except BadSignature:
            signed_id = None
        if signed_id != str(activity_id):
            return Response(
                {"detail": "This link has expired. Reload the Apex Quantum page and open the file again."},
                status=status.HTTP_403_FORBIDDEN,
            )
        activity = get_object_or_404(ApexActivity.objects.exclude(file_name=""), id=activity_id)
        extension = os.path.splitext(activity.file_name)[1].lower()

        def stream():
            chunks = ApexActivityChunk.objects.filter(activity_id=activity.id)
            for index in range(chunks.count()):
                yield bytes(chunks.values_list("data", flat=True).get(index=index))

        response = StreamingHttpResponse(
            stream(), content_type=CONTENT_TYPES.get(extension, "application/octet-stream")
        )
        response["Content-Length"] = activity.file_size
        response["Content-Disposition"] = content_disposition_header(extension != ".pdf", activity.file_name)
        response["Cache-Control"] = "private, max-age=3600"
        return response


class AdminProgramView(APIView):
    permission_classes = [IsAdminUserRole]

    def patch(self, request):
        serializer = ApexProgramSerializer(ApexProgram.load(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        program = serializer.save()
        _log_admin_action(request.user, "update_apex_program", "ApexProgram", str(program.pk), program.title)
        return Response(serializer.data)


class AdminQuizzesView(APIView):
    permission_classes = [IsAdminOrMonitor]

    def get(self, request):
        quizzes = ApexQuiz.objects.annotate(attempt_count=Count("attempts")).order_by("date", "id")
        rows = ApexQuizAdminSerializer(quizzes, many=True).data
        if not request.user.is_admin:
            # A monitor may also take these quizzes, so the questions and answers stay hidden.
            rows = [{**row, "questions": []} for row in rows]
        return Response(rows)

    def post(self, request):
        serializer = ApexQuizAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        quiz = serializer.save()
        _log_admin_action(request.user, "create_apex_quiz", "ApexQuiz", str(quiz.id), quiz.title)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class AdminQuizDetailView(APIView):
    permission_classes = [IsAdminUserRole]

    def patch(self, request, quiz_id):
        quiz = get_object_or_404(ApexQuiz, id=quiz_id)
        serializer = ApexQuizAdminSerializer(quiz, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        _log_admin_action(request.user, "update_apex_quiz", "ApexQuiz", str(quiz.id), quiz.title)
        return Response(serializer.data)

    def delete(self, request, quiz_id):
        quiz = get_object_or_404(ApexQuiz, id=quiz_id)
        _log_admin_action(request.user, "delete_apex_quiz", "ApexQuiz", str(quiz_id), quiz.title)
        quiz.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminQuizTryView(APIView):
    """An admin takes any quiz, published or not, as a participant would, to check it.
    Nothing is saved: the jumbled copy travels in a signed token and comes back with the answers."""

    permission_classes = [IsAdminUserRole]
    SALT = "apex-quiz-try"
    # Longer than the longest quiz, so a slow trial can still be submitted.
    TOKEN_MAX_AGE_SECONDS = 4 * 60 * 60

    def get(self, request, quiz_id):
        quiz = get_object_or_404(ApexQuiz, id=quiz_id)
        card = _quiz_card(quiz, None, _today(), True)
        return Response({**card, "is_published": quiz.is_published, "jumbled": quiz.jumbled, "result": None})

    def post(self, request, quiz_id):
        """Start a trial run, or with a token, submit one and get it graded with every answer shown."""
        quiz = get_object_or_404(ApexQuiz, id=quiz_id)
        token = request.data.get("token")
        if token is None:
            if not quiz.questions:
                return Response({"detail": "Add questions before trying the quiz."}, status=status.HTTP_400_BAD_REQUEST)
            attempt = ApexQuizAttempt(
                quiz=quiz,
                questions=quiz.questions_for_attempt(),
                total=len(quiz.questions),
                deadline=timezone.now() + timedelta(minutes=quiz.duration_minutes),
            )
            signed = signing.dumps(
                {"quiz": quiz.id, "questions": attempt.questions, "started": attempt.started_at.timestamp()},
                salt=self.SALT,
                compress=True,
            )
            return Response({**_attempt_payload(attempt), "token": signed})
        try:
            data = signing.loads(str(token), salt=self.SALT, max_age=self.TOKEN_MAX_AGE_SECONDS)
        except BadSignature:
            return Response({"detail": "This trial has expired. Start it again."}, status=status.HTTP_400_BAD_REQUEST)
        if data.get("quiz") != quiz.id:
            return Response({"detail": "This trial belongs to another quiz."}, status=status.HTTP_400_BAD_REQUEST)
        started_at = datetime.fromtimestamp(data["started"], tz=UTC)
        attempt = ApexQuizAttempt(
            quiz=quiz,
            questions=data["questions"],
            answers=_clean_answers(request.data.get("answers"), data["questions"]) or {},
            total=len(data["questions"]),
            started_at=started_at,
            deadline=started_at + timedelta(minutes=quiz.duration_minutes),
        )
        attempt.grade()
        attempt.submitted_at = min(timezone.now(), attempt.deadline)
        return Response(_attempt_payload(attempt, show_answers=True))


class AdminQuizResultsView(APIView):
    permission_classes = [IsAdminOrMonitor]

    def get(self, request, quiz_id):
        quiz = get_object_or_404(ApexQuiz, id=quiz_id)
        rows = []
        for attempt in quiz.attempts.select_related("user__apex_registration"):
            attempt.close_if_expired()
            registration = getattr(attempt.user, "apex_registration", None)
            rows.append(
                {
                    "id": attempt.id,
                    "full_name": registration.full_name if registration else attempt.user.name,
                    "organization": registration.organization if registration else "",
                    "designation": registration.designation if registration else "",
                    "score": attempt.score,
                    "total": attempt.total,
                    "started_at": attempt.started_at,
                    "submitted_at": attempt.submitted_at,
                    "time_taken_seconds": attempt.time_taken_seconds,
                    "leave_count": attempt.leave_count,
                    "auto_submitted": attempt.leave_count >= attempt.MAX_LEAVES,
                }
            )
        rows.sort(key=lambda row: (row["submitted_at"] is None, -row["score"], row["time_taken_seconds"]))
        return Response(rows)


class AdminAttemptDetailView(APIView):
    permission_classes = [IsAdminUserRole]

    def delete(self, request, attempt_id):
        """Removing an attempt lets the participant take the quiz again."""
        attempt = get_object_or_404(ApexQuizAttempt, id=attempt_id)
        _log_admin_action(
            request.user, "reset_apex_attempt", "ApexQuizAttempt", str(attempt_id), f"user={attempt.user_id}"
        )
        attempt.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminActivitiesView(APIView):
    permission_classes = [IsAdminOrMonitor]

    def get(self, request):
        return Response(ApexActivityAdminSerializer(ApexActivity.objects.all(), many=True).data)

    def post(self, request):
        serializer = ApexActivityAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        activity = serializer.save()
        _log_admin_action(request.user, "create_apex_activity", "ApexActivity", str(activity.id), activity.title)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class AdminActivityDetailView(APIView):
    permission_classes = [IsAdminUserRole]

    def patch(self, request, activity_id):
        activity = get_object_or_404(ApexActivity, id=activity_id)
        serializer = ApexActivityAdminSerializer(activity, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        _log_admin_action(request.user, "update_apex_activity", "ApexActivity", str(activity.id), activity.title)
        return Response(serializer.data)

    def delete(self, request, activity_id):
        activity = get_object_or_404(ApexActivity, id=activity_id)
        _log_admin_action(request.user, "delete_apex_activity", "ApexActivity", str(activity_id), activity.title)
        activity.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
