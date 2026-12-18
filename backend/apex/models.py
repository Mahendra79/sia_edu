from __future__ import annotations

import random
from datetime import timedelta

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from apex import hidden_qubit, phase_run, quantum_core, qubit_target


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
    # The team leader can always submit the capstone; the admin can let other members do it too.
    can_submit_capstone = models.BooleanField(default=False, db_default=False)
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
    # Each participant gets the questions, and the options of each, in their own random order.
    jumbled = models.BooleanField(default=True, db_default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["date", "id"]

    def __str__(self) -> str:
        return f"{self.date}: {self.title}"

    def questions_for_attempt(self) -> list:
        """The copy of the questions a new attempt keeps and is graded on."""
        if not self.jumbled:
            return self.questions
        rng = random.SystemRandom()
        copy = []
        for question in rng.sample(self.questions, len(self.questions)):
            order = rng.sample(range(len(question["options"])), len(question["options"]))
            copy.append(
                {
                    "text": question["text"],
                    "options": [question["options"][index] for index in order],
                    "correct": order.index(question["correct"]),
                }
            )
        return copy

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

    def grade(self) -> None:
        self.score = sum(
            1 for index, question in enumerate(self.questions) if self.answers.get(str(index)) == question["correct"]
        )

    def finish(self) -> None:
        """Grade the saved answers and close the attempt."""
        self.grade()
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
        (quantum_core.KIND, "Quantum Core duel"),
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
    # Quantum Core only: Start game plays the computer at once instead of waiting for an opponent.
    vs_computer = models.BooleanField(default=False, db_default=False)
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
    def possible(self) -> int:
        """What the run is worth: one point a task, or a duel's whole score."""
        return sum(task.get("possible", 1) for task in self.tasks)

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


class ApexDuelMatch(models.Model):
    """One Quantum Core game between two participants, or one against the computer.

    Seat 0 moves first. While someone waits for an opponent, the row has only player0.
    """

    OUTCOME_WIN = "win"
    OUTCOME_DRAW = "draw"
    OUTCOME_LEFT = "left"
    OUTCOME_DISPUTED = "disputed"

    challenge = models.ForeignKey(ApexChallenge, on_delete=models.CASCADE, related_name="duels")
    player0 = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    player1 = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name="+")
    vs_cpu = models.BooleanField(default=False)
    # Both pages deal the board from it, so they stay the same.
    seed = models.PositiveBigIntegerField(default=0)
    # The Realtime channel of this game. Unguessable, so no one else can listen in.
    channel = models.CharField(max_length=40, blank=True, default="")
    # [[from, to, gate, partner, side], ...] in the order played.
    moves = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    # When each page last reached the server. A player gone too long loses.
    seen0 = models.DateTimeField(null=True, blank=True)
    seen1 = models.DateTimeField(null=True, blank=True)
    # What each page says happened: {"0": {"winner": 0 | 1 | None, "reason": str, "moves": n}}
    reports = models.JSONField(default=dict, blank=True)
    winner = models.PositiveSmallIntegerField(null=True, blank=True)
    outcome = models.CharField(max_length=12, blank=True, default="")

    class Meta:
        ordering = ["id"]

    def player(self, seat):
        return self.player0 if seat == 0 else self.player1

    def seat_of(self, user_id) -> int:
        return 0 if self.player0_id == user_id else 1


class ApexCapstone(models.Model):
    """The single capstone project of the FDP (always row 1)."""

    MB = 1024 * 1024
    # The Supabase free plan holds 500 MB for the whole database, so all capstone files of all
    # teams together stop well short of that, whatever the per-team limit says.
    STORAGE_LIMIT_BYTES = 300 * MB
    DATABASE_LIMIT_BYTES = 500 * MB
    MAX_TEAM_MB = 100

    title = models.CharField(max_length=200, default="Capstone project")
    instructions = models.TextField(blank=True, default="")
    # Teams see the capstone and can work on it only while it is open.
    is_open = models.BooleanField(default=False)
    deadline = models.DateTimeField(null=True, blank=True)
    # All the files of one team together.
    max_total_mb = models.PositiveSmallIntegerField(
        default=25, validators=[MinValueValidator(1), MaxValueValidator(MAX_TEAM_MB)]
    )
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return self.title

    @classmethod
    def load(cls) -> "ApexCapstone":
        capstone, _ = cls.objects.get_or_create(pk=1)
        return capstone

    @classmethod
    def current(cls) -> "ApexCapstone":
        """Like load(), without writing anything when nothing has been saved yet."""
        return cls.objects.filter(pk=1).first() or cls(pk=1)

    @property
    def max_total_bytes(self) -> int:
        return self.max_total_mb * self.MB

    def is_past_deadline(self) -> bool:
        return self.deadline is not None and timezone.now() > self.deadline


class ApexCapstoneSubmission(models.Model):
    team = models.OneToOneField(ApexTeam, on_delete=models.CASCADE, related_name="capstone")
    title = models.CharField(max_length=200, blank=True, default="")
    description = models.TextField(blank=True, default="")
    # Empty while the team is still working on it. A submitted capstone is final; any change
    # (possible only after the admin allows a re-upload) empties it again until it is resubmitted.
    submitted_at = models.DateTimeField(null=True, blank=True)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    # Set by the admin to let this team change and resubmit its work, even after submitting or after
    # the deadline. Submitting again clears it.
    unlocked = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"{self.team}: {self.title}"


class ApexCapstoneFile(models.Model):
    KIND_ZIP = "zip"
    KIND_PPT = "ppt"
    KIND_DOC = "doc"
    KIND_CHOICES = ((KIND_ZIP, "ZIP"), (KIND_PPT, "PPT"), (KIND_DOC, "DOCX"))

    submission = models.ForeignKey(ApexCapstoneSubmission, on_delete=models.CASCADE, related_name="files")
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    file_name = models.CharField(max_length=255)
    file_size = models.PositiveIntegerField()
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    uploaded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["submission_id", "kind"]
        constraints = [models.UniqueConstraint(fields=["submission", "kind"], name="apex_one_capstone_file_per_kind")]


class ApexCapstoneChunk(models.Model):
    """File contents, kept in the database like activity files (the Render disk is wiped on deploy)."""

    SIZE = 512 * 1024

    file = models.ForeignKey(ApexCapstoneFile, on_delete=models.CASCADE, related_name="chunks")
    index = models.PositiveIntegerField()
    data = models.BinaryField()

    class Meta:
        ordering = ["index"]
        constraints = [models.UniqueConstraint(fields=["file", "index"], name="apex_unique_capstone_chunk")]


class ApexResearchSettings(models.Model):
    """Whether Rising Researcher is shown, and until when it takes ideas (always row 1)."""

    # Inactive: participants do not see it at all. The default keeps it on, as it was before this switch.
    is_active = models.BooleanField(default=True, db_default=True)
    # After this time ideas can still be read, but no longer submitted or changed. Empty: no end.
    closes_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def load(cls) -> "ApexResearchSettings":
        settings_row, _ = cls.objects.get_or_create(pk=1)
        return settings_row

    @classmethod
    def current(cls) -> "ApexResearchSettings":
        """Like load(), without writing anything when nothing has been saved yet."""
        return cls.objects.filter(pk=1).first() or cls(pk=1)

    def is_past_close(self) -> bool:
        return self.closes_at is not None and timezone.now() > self.closes_at

    @property
    def accepting(self) -> bool:
        return self.is_active and not self.is_past_close()


class ApexResearchIdea(models.Model):
    """An optional "Rising Researcher" idea: one per participant, which they can edit later."""

    TYPE_STUDENT = "student"
    TYPE_FACULTY = "faculty"
    TYPE_CHOICES = ((TYPE_STUDENT, "Student researcher"), (TYPE_FACULTY, "Faculty researcher"))
    ABSTRACT_MAX = 5000
    # Small enough to keep in the database row itself (the Render disk is wiped on deploy).
    FILE_MAX_BYTES = 1024 * 1024

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="apex_research_idea")
    title = models.CharField(max_length=200)
    researcher_type = models.CharField(max_length=10, choices=TYPE_CHOICES)
    abstract = models.TextField(max_length=ABSTRACT_MAX)
    file_name = models.CharField(max_length=255, blank=True, default="")
    file_size = models.PositiveIntegerField(default=0)
    file_data = models.BinaryField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.title
