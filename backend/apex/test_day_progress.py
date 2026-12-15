from datetime import datetime, time, timedelta

from django.test import TestCase

from accounts.models import User
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexQuiz, ApexQuizAttempt, ApexRegistration
from apex.progress import DAY_KEYS, PROGRAM_TIMEZONE, participant_progress, today

QUESTIONS = [{"text": "Q", "options": ["a", "b"], "correct": 0}] * 4


class DayProgressTests(TestCase):
    def setUp(self):
        self.days = [today() - timedelta(days=2), today() - timedelta(days=1)]
        self.people = [self.register(f"p{index}") for index in range(3)]
        self.quizzes = [
            ApexQuiz.objects.create(title=str(day), date=day, questions=QUESTIONS, is_published=True)
            for day in self.days
        ]

    def register(self, name):
        user = User.objects.create_user(name, f"{name}@example.com", "Pass123!x", name=name, phone=f"900000000{name[1]}")
        return ApexRegistration.objects.create(
            user=user, full_name=name, organization="KSV", designation="Professor", qualification="PhD"
        )

    def take_quiz(self, person, quiz, score, seconds):
        start = datetime.combine(quiz.date, time(10), PROGRAM_TIMEZONE)
        ApexQuizAttempt.objects.create(
            user=person.user, quiz=quiz, questions=QUESTIONS, total=4, score=score, started_at=start,
            deadline=start + timedelta(minutes=10), submitted_at=start + timedelta(seconds=seconds),
        )

    def play(self, person, day, solved):
        # Just after midnight in India is still the day before for the server clock.
        start = datetime.combine(day, time(0, 30), PROGRAM_TIMEZONE)
        tasks = [{"solved": index < solved, "seconds": 20 if index < solved else 0} for index in range(7)]
        ApexChallengeAttempt.objects.create(
            user=person.user, challenge=ApexChallenge.objects.first(), tasks=tasks, task_started_at=start,
            started_at=start, deadline=start + timedelta(minutes=15), finished_at=start + timedelta(minutes=5),
        )

    def test_results_are_split_by_day_and_add_up(self):
        early, late, absent = self.people
        self.take_quiz(early, self.quizzes[0], 3, 100)
        self.take_quiz(early, self.quizzes[1], 1, 50)
        self.take_quiz(late, self.quizzes[1], 4, 80)
        self.play(early, self.days[0], 5)
        self.play(late, self.days[1], 2)
        progress = participant_progress(self.people)
        first, second = [day.isoformat() for day in self.days]

        def read(person, day, *keys):
            return tuple(progress[person.id]["days"][day][key] for key in keys)

        quiz = ("score", "possible", "quizzes_taken", "quizzes_total", "time_seconds")
        challenge = ("challenge_solved", "challenge_possible", "challenge_time_seconds")
        self.assertEqual(read(early, first, *quiz, *challenge), (3, 4, 1, 1, 100, 5, 7, 100))
        self.assertEqual(read(early, second, *quiz, *challenge), (1, 4, 1, 1, 50, 0, 0, 0))
        self.assertEqual(read(late, first, *quiz, *challenge), (0, 4, 0, 1, 0, 0, 0, 0))
        self.assertEqual(read(late, second, *quiz, *challenge), (4, 4, 1, 1, 80, 2, 7, 40))
        # Never played: it counts as zero on the day the challenge was first played.
        self.assertEqual(read(absent, first, *challenge), (0, 7, 0))
        self.assertEqual(read(absent, second, *challenge), (0, 0, 0))
        for stats in progress.values():
            for key in DAY_KEYS:
                self.assertEqual(stats[key], sum(day[key] for day in stats["days"].values()))
            self.assertEqual((stats["possible"], stats["challenge_possible"]), (8, 7))
