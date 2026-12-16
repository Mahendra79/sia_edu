from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from apex import hidden_qubit, phase_run, qubit_target


class ApexProgram(models.Model):
    """The single FDP shown on the Apex Quantum tab (always row 1)."""

    title = models.CharField(max_length=160, default="FDP")
    tagline = models.CharField(max_length=300, blank=True, default="")
    venue = models.CharField(max_length=200, blank=True, default="")
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    registration_open = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return self.title

    @classmethod
    def load(cls) -> "ApexProgram":
        program, _ = cls.objects.get_or_create(pk=1)
        return program


class ApexTeam(models.Model):
    name = models.CharField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return self.name


class ApexRegistration(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="apex_registration")
    full_name = models.CharField(max_length=150)
    organization = models.CharField(max_length=200)
    designation = models.CharField(max_length=150)
    # Empty only for people who registered before this field existed.
    qualification = models.CharField(max_length=150, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    mobile = models.CharField(max_length=20, blank=True, default="")
    team = models.ForeignKey(ApexTeam, on_delete=models.SET_NULL, null=True, blank=True, related_name="members")
    is_leader = models.BooleanField(default=False)
    # A monitor can look at the Apex admin page but change nothing. The database default lets
    # an older version of the site keep saving registrations while a new one is being deployed.
    is_monitor = models.BooleanField(default=False, db_default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["team"], condition=models.Q(is_leader=True), name="apex_one_leader_per_team"
            )
        ]

    def __str__(self) -> str:
        return f"{self.full_name} ({self.organization})"


class ApexQuiz(models.Model):
    title = models.CharField(max_length=200)
    date = models.DateField(db_index=True)
    duration_minutes = models.PositiveSmallIntegerField(
        default=10, validators=[MinValueValidator(1), MaxValueValidator(180)]
    )
    # [{"text": str, "options": [str, ...], "correct": int}, ...]
    questions = models.JSONField(default=list, blank=True)
    is_published = models.BooleanField(default=False, db_index=True)
    # People who submitted can see each question, their choice and the correct option.
    show_answers = models.BooleanField(default=False, db_default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["date", "id"]

    def __str__(self) -> str:
        return f"{self.date}: {self.title}"

    @property
    def question_count(self) -> int:
        return len(self.questions)


class ApexQuizAttempt(models.Model):
    # Extra seconds accepted after the deadline to absorb network latency.
    GRACE_SECONDS = 15
    # Leaving the quiz: the first time is a warning, the second submits it.
    MAX_LEAVES = 2

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="apex_attempts")
    quiz = models.ForeignKey(ApexQuiz, on_delete=models.CASCADE, related_name="attempts")
    # Copied from the quiz at start, so later admin edits never change a running or graded attempt.
    questions = models.JSONField()
    # {"<question index>": <option index>}
    answers = models.JSONField(default=dict, blank=True)
    started_at = models.DateTimeField(default=timezone.now)
    deadline = models.DateTimeField()
    submitted_at = models.DateTimeField(null=True, blank=True)
    score = models.PositiveSmallIntegerField(default=0)
    total = models.PositiveSmallIntegerField(default=0)
    leave_count = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["-score", "submitted_at"]
        constraints = [models.UniqueConstraint(fields=["user", "quiz"], name="apex_one_attempt_per_quiz")]

    @property
    def time_taken_seconds(self) -> int:
        return int((self.submitted_at - self.started_at).total_seconds()) if self.submitted_at else 0

    @property
    def accepts_answers(self) -> bool:
        return self.submitted_at is None and timezone.now() <= self.deadline + timedelta(seconds=self.GRACE_SECONDS)

    def finish(self) -> None:
        """Grade the saved answers and close the attempt."""
        self.score = sum(
            1 for index, question in enumerate(self.questions) if self.answers.get(str(index)) == question["correct"]
        )
        self.submitted_at = min(timezone.now(), self.deadline)
        self.save(update_fields=["answers", "score", "submitted_at", "leave_count"])

    def close_if_expired(self) -> None:
        """Grade an attempt whose time ran out while the participant was away."""
        if self.submitted_at is None and not self.accepts_answers:
            self.finish()


class ApexActivity(models.Model):
    KIND_PPT = "ppt"
    KIND_PDF = "pdf"
    KIND_COLAB = "colab"
    KIND_CHOICES = ((KIND_PPT, "PPT"), (KIND_PDF, "PDF"), (KIND_COLAB, "Colab notebook"))

    title = models.CharField(max_length=200)
    description = models.CharField(max_length=500, blank=True, default="")
    date = models.DateField(db_index=True)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    link = models.URLField(max_length=1000, blank=True, default="")
    file_name = models.CharField(max_length=255, blank=True, default="")
    file_size = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["date", "id"]
        verbose_name_plural = "apex activities"

    def __str__(self) -> str:
        return f"{self.date}: {self.title}"


class ApexActivityChunk(models.Model):
    """Uploaded file contents. Kept in the database because the Render disk is wiped on
    every deploy, and split up so a download never loads a whole file into memory."""

    SIZE = 512 * 1024

    activity = models.ForeignKey(ApexActivity, on_delete=models.CASCADE, related_name="chunks")
    index = models.PositiveIntegerField()
    data = models.BinaryField()

    class Meta:
        ordering = ["index"]
        constraints = [models.UniqueConstraint(fields=["activity", "index"], name="apex_unique_activity_chunk")]


class ApexExplore(models.Model):
    """An HTML page or link that participants open in a new tab."""

    title = models.CharField(max_length=200)
    description = models.CharField(max_length=500, blank=True, default="")
    link = models.URLField(max_length=1000, blank=True, default="")
    file_name = models.CharField(max_length=255, blank=True, default="")
    content = models.BinaryField(default=bytes, blank=True)
    # Empty: opens for a team as soon as it has a leader.
    opens_at = models.DateTimeField(null=True, blank=True)
    # Empty: for everyone.
    teams = models.ManyToManyField(ApexTeam, blank=True, related_name="explores")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return self.title


class ApexExploreOpen(models.Model):
    registration = models.ForeignKey(ApexRegistration, on_delete=models.CASCADE, related_name="explore_opens")
    explore = models.ForeignKey(ApexExplore, on_delete=models.CASCADE, related_name="opens")
    opened_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["registration", "explore"], name="apex_open_once")]


class ApexChallenge(models.Model):
    KIND_TEXT = "text"
    KIND_CHOICES = (
        (KIND_TEXT, "Text only"),
        (qubit_target.KIND, "Target the qubit state"),
        (hidden_qubit.KIND, "The hidden qubit"),
        (phase_run.KIND, "Phase Run"),
    )

    title = models.CharField(max_length=200)
    description = models.TextField(max_length=5000, blank=True, default="")
    # Switched by the admin: unlocked for everyone, or locked.
    is_active = models.BooleanField(default=False)
    # The program day it belongs to. It stays locked before that day. Empty: any day.
    date = models.DateField(null=True, blank=True)
    kind = models.CharField(max_length=20, choices=KIND_CHOICES, default=KIND_TEXT)
    # Used by the playable kinds only.
    duration_minutes = models.PositiveSmallIntegerField(
        default=15, validators=[MinValueValidator(1), MaxValueValidator(180)]
    )
    # After their first run, participants may play again as often as they like while it is
    # unlocked. Those runs are practice: the first result stays the one that counts.
    unlimited_tries = models.BooleanField(default=False, db_default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return self.title


class ApexChallengeAttempt(models.Model):
    """One participant's run. Each task has its own clock; only solved tasks count for score and time."""

    # Extra seconds accepted after the deadline to absorb network latency.
    GRACE_SECONDS = 5
    # Leaving the challenge, as in a quiz: the first time is a warning, the second finishes it.
    MAX_LEAVES = 2

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="apex_challenge_attempts")
    challenge = models.ForeignKey(ApexChallenge, on_delete=models.CASCADE, related_name="attempts")
    # In the order this participant plays them; see make_tasks in each game module.
    tasks = models.JSONField()
    current = models.PositiveSmallIntegerField(default=0)
    task_started_at = models.DateTimeField()
    started_at = models.DateTimeField()
    deadline = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)
    leave_count = models.PositiveSmallIntegerField(default=0, db_default=0)
    # A run played after the one that counts (see ApexChallenge.unlimited_tries). Never scored.
    is_practice = models.BooleanField(default=False, db_default=False)

    class Meta:
        # One run that counts and at most one practice run per participant.
        constraints = [
            models.UniqueConstraint(fields=["user", "challenge", "is_practice"], name="apex_one_attempt_per_challenge")
        ]

    @property
    def solved(self) -> float:
        """The score. A hidden qubit case can be worth part of a point."""
        return sum(task.get("points", task["solved"]) for task in self.tasks)

    @property
    def time_seconds(self) -> int:
        return sum(task["seconds"] for task in self.tasks if task["solved"])

    def complete(self, **result) -> None:
        """The current task is over: store its result and how long it took."""
        seconds = (min(timezone.now(), self.deadline) - self.task_started_at).total_seconds()
        self.tasks[self.current].update(seconds=max(1, round(seconds)), **result)
        if self.current == len(self.tasks) - 1:
            self.finished_at = min(timezone.now(), self.deadline)
            self.drop_play_data()
        self.save()

    def go_next(self) -> None:
        """Move on. A task left unsolved stays not complete."""
        if self.current == len(self.tasks) - 1:
            self.finish()
            return
        self.current += 1
        self.task_started_at = timezone.now()
        self.save()

    def finish(self) -> None:
        self.finished_at = min(timezone.now(), self.deadline)
        self.drop_play_data()
        self.save(update_fields=["finished_at", "leave_count", "tasks"])

    def drop_play_data(self) -> None:
        """Removes what only playing needs, so a finished run is small to read."""
        if self.challenge.kind == hidden_qubit.KIND:
            for task in self.tasks:
                for key in hidden_qubit.PLAY_ONLY:
                    task.pop(key, None)

    def record_leave(self, count) -> None:
        """The page sends its total, not "one more", so a repeated request changes nothing."""
        if self.finished_at is not None or type(count) is not int:
            return
        self.leave_count = max(self.leave_count, min(count, self.MAX_LEAVES))
        if self.leave_count >= self.MAX_LEAVES:
            self.finish()
        else:
            self.save(update_fields=["leave_count"])

    def close_if_expired(self) -> None:
        if self.finished_at is None and timezone.now() > self.deadline + timedelta(seconds=self.GRACE_SECONDS):
            self.finish()
