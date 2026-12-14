from datetime import timedelta
from unittest import mock

from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.hashers import LightArgon2PasswordHasher
from accounts.models import User
from accounts.throttles import LoginAccountThrottle
from apex.models import ApexQuiz, ApexRegistration, ApexTeam
from apex.progress import today


class SpeedTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000002")
        team = ApexTeam.objects.create(name="Alpha")
        ApexRegistration.objects.create(
            user=self.user, full_name="Asha", organization="KSV", designation="Professor", team=team
        )
        self.quiz = ApexQuiz.objects.create(
            title="Q", date=today(), is_published=True, questions=[{"text": "a", "options": ["1", "2"], "correct": 0}]
        )

    def portal(self):
        return self.client.get(reverse("apex-portal"))

    def test_portal_needs_few_queries_and_shows_edits_at_once(self):
        self.client.force_authenticate(self.user)
        self.portal()
        with self.assertNumQueries(5):
            response = self.portal()
        self.assertNotIn("correct", response.content.decode())
        self.quiz.title = "Renamed"
        self.quiz.save()
        self.assertIn("Renamed", self.portal().content.decode())
        self.quiz.date = today() + timedelta(days=1)
        self.quiz.save()
        self.assertNotIn("Renamed", self.portal().content.decode())
        self.quiz.delete()
        self.assertEqual(self.portal().status_code, 200)

    def test_light_password_hash_and_account_login_limit(self):
        hasher = LightArgon2PasswordHasher()
        encoded = hasher.encode("Pass123!x", hasher.salt())
        self.assertTrue(check_password("Pass123!x", encoded))
        self.assertFalse(check_password("wrong", encoded))
        path = "accounts.hashers.LightArgon2PasswordHasher"
        old = make_password("Pass123!x")
        with self.settings(PASSWORD_HASHERS=[path, "django.contrib.auth.hashers.PBKDF2PasswordHasher"]):
            self.assertTrue(check_password("Pass123!x", old))
            self.assertTrue(make_password("x").startswith("argon2"))

        with mock.patch.object(LoginAccountThrottle, "get_rate", lambda self: "2/min"):
            codes = [
                self.client.post(reverse("login"), {"username": name, "password": "bad"}, format="json").status_code
                for name in ("asha", "ASHA", "asha", "other")
            ]
        self.assertEqual(codes, [401, 401, 429, 401])
