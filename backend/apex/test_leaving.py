from datetime import timedelta

from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexQuiz, ApexQuizAttempt, ApexRegistration
from apex.progress import today


class LeavingQuizTests(APITestCase):
    def setUp(self):
        user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000002")
        ApexRegistration.objects.create(user=user, full_name="Asha", organization="KSV", designation="Professor")
        questions = [{"text": "a", "options": ["1", "2"], "correct": 0}] * 2
        quiz = ApexQuiz.objects.create(title="Q", date=today(), is_published=True, questions=questions, jumbled=False)
        self.quiz_url = reverse("apex-quiz", args=[quiz.id])
        self.results_url = reverse("apex-admin-results", args=[quiz.id])
        self.client.force_authenticate(user)
        self.attempt_url = reverse("apex-attempt", args=[self.client.post(self.quiz_url).data["id"]])

    def save(self, leaves):
        data = {"answers": {"0": 0}, "leave_count": leaves}
        return self.client.put(self.attempt_url, data, format="json").data["submitted"]

    def reopen(self):
        attempt = ApexQuizAttempt.objects.get()
        attempt.started_at -= timedelta(seconds=30)
        attempt.save()
        return self.client.post(self.quiz_url).data

    def test_first_leave_warns_and_second_submits_with_saved_answers(self):
        self.assertFalse(self.save(1))
        self.assertFalse(self.save(1))
        self.assertFalse(self.save(0))
        self.assertEqual(ApexQuizAttempt.objects.get().leave_count, 1)
        self.assertTrue(self.save(2))
        result = self.client.get(self.quiz_url).data["result"]
        self.assertEqual((result["score"], result["leave_count"]), (1, 2))
        boss = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000003", is_staff=True
        )
        self.client.force_authenticate(boss)
        row = self.client.get(self.results_url).data[0]
        self.assertEqual((row["leave_count"], row["auto_submitted"]), (2, True))

    def test_reopening_counts_but_a_repeated_start_does_not(self):
        self.assertEqual(self.client.post(self.quiz_url).data["leave_count"], 0)
        data = self.reopen()
        self.assertEqual((data["leave_count"], data["submitted"]), (1, False))
        data = self.reopen()
        self.assertEqual((data["leave_count"], data["submitted"]), (2, True))
