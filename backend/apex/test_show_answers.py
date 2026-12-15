from datetime import timedelta

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexQuiz, ApexQuizAttempt, ApexRegistration
from apex.progress import today

QUESTIONS = [
    {"text": "First", "options": ["a", "b"], "correct": 1},
    {"text": "Second", "options": ["a", "b"], "correct": 0},
    {"text": "Third", "options": ["a", "b"], "correct": 0},
]


class ShowAnswersTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000001", is_staff=True
        )
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000002")
        ApexRegistration.objects.create(
            user=self.user, full_name="Asha", organization="KSV", designation="Professor", qualification="PhD"
        )
        self.quiz = ApexQuiz.objects.create(title="Day 1", date=today(), questions=QUESTIONS, is_published=True)

    def add_attempt(self, submitted=True):
        now = timezone.now()
        return ApexQuizAttempt.objects.create(
            user=self.user, quiz=self.quiz, questions=QUESTIONS, total=3, answers={"0": 1, "1": 1}, score=1,
            started_at=now, deadline=now + timedelta(minutes=10), submitted_at=now if submitted else None,
        )

    def switch(self, value, user=None):
        self.client.force_authenticate(user or self.admin)
        url = reverse("apex-admin-quiz", args=[self.quiz.id])
        return self.client.patch(url, {"show_answers": value}, format="json")

    def open_quiz(self):
        self.client.force_authenticate(self.user)
        return self.client.get(reverse("apex-quiz", args=[self.quiz.id])).data

    def test_answers_are_hidden_until_the_admin_shows_them(self):
        self.add_attempt()
        self.assertNotIn("review", self.open_quiz()["result"])
        self.assertEqual(self.switch(True).status_code, 200)
        review = self.open_quiz()["result"]["review"]
        self.assertEqual([(row["correct"], row["chosen"]) for row in review], [(1, 1), (0, 1), (0, None)])
        portal = self.client.get(reverse("apex-portal")).data
        self.assertTrue(next(q for day in portal["days"] for q in day["quizzes"])["show_answers"])
        self.switch(False)
        self.assertNotIn("review", self.open_quiz()["result"])

    def test_answers_never_reach_someone_who_has_not_submitted(self):
        self.switch(True)
        self.assertNotIn("correct", str(self.open_quiz()))
        self.add_attempt(submitted=False)
        self.assertNotIn("correct", str(self.open_quiz()))
        running = self.client.post(reverse("apex-quiz", args=[self.quiz.id])).data
        self.assertNotIn("review", running)
        self.assertNotIn("correct", str(running["questions"]))

    def test_only_an_admin_can_switch(self):
        self.assertEqual(self.switch(True, self.user).status_code, 403)
