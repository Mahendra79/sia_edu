from django.urls import get_resolver, reverse
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexChallenge, ApexQuiz, ApexRegistration
from apex.progress import today

QUESTIONS = [{"text": "Secret question", "options": ["a", "b"], "correct": 1}]
READABLE = {
    "apex-admin-registrations",
    "apex-admin-teams",
    "apex-admin-explores",
    "apex-admin-challenges",
    "apex-admin-challenge-results",
    "apex-admin-quizzes",
    "apex-admin-results",
    "apex-admin-activities",
}


class MonitorTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000001", is_staff=True
        )
        self.person = self.register("asha", "9000000002")
        self.other = self.register("ravi", "9000000003")
        self.quiz = ApexQuiz.objects.create(title="Day 1", date=today(), questions=QUESTIONS)
        self.challenge = ApexChallenge.objects.first()

    def register(self, name, phone):
        user = User.objects.create_user(name, f"{name}@example.com", "Pass123!x", name=name, phone=phone)
        return ApexRegistration.objects.create(
            user=user, full_name=name, organization="KSV", designation="Professor", qualification="PhD",
            email=f"{name}@example.com", mobile=phone,
        )

    def set_monitor(self, value, by=None, person=None):
        self.client.force_authenticate(by or self.admin)
        return self.client.patch(
            reverse("apex-admin-registration", args=[(person or self.person).id]), {"is_monitor": value}, format="json"
        )

    def login(self, person):
        # A fresh copy, as on a real request.
        self.client.force_authenticate(User.objects.get(id=person.user_id))

    def admin_urls(self):
        ids = {"quiz_id": self.quiz.id, "challenge_id": self.challenge.id}
        for name, entries in get_resolver().reverse_dict.lists():
            if isinstance(name, str) and name.startswith("apex-admin-"):
                params = entries[0][0][0][1]
                yield name, reverse(name, kwargs={key: ids.get(key, self.other.id) for key in params})

    def test_admin_adds_and_removes_a_monitor(self):
        self.assertTrue(self.set_monitor(True).data["is_monitor"])
        self.login(self.person)
        self.assertTrue(self.client.get(reverse("profile")).data["is_apex_monitor"])
        self.assertEqual(self.client.get(reverse("apex-admin-teams")).status_code, 200)
        self.assertFalse(self.set_monitor(False).data["is_monitor"])
        self.login(self.person)
        self.assertFalse(self.client.get(reverse("profile")).data["is_apex_monitor"])
        self.assertEqual(self.client.get(reverse("apex-admin-teams")).status_code, 403)

    def test_a_monitor_can_read_but_never_change(self):
        self.set_monitor(True)
        self.login(self.person)
        seen = set()
        for name, url in self.admin_urls():
            with self.subTest(name):
                if name in READABLE:
                    self.assertEqual(self.client.get(url).status_code, 200)
                for method in ("post", "patch", "put", "delete"):
                    self.assertEqual(getattr(self.client, method)(url, {}, format="json").status_code, 403, method)
            seen.add(name)
        self.assertTrue(READABLE < seen)
        self.assertTrue(ApexRegistration.objects.filter(id=self.other.id).exists())

    def test_other_people_see_nothing(self):
        self.login(self.other)
        for name, url in self.admin_urls():
            with self.subTest(name):
                self.assertEqual(self.client.get(url).status_code, 403)

    def test_a_monitor_cannot_open_other_admin_pages(self):
        self.set_monitor(True)
        self.login(self.person)
        self.assertEqual(self.client.get(reverse("admin-users")).status_code, 403)

    def test_contacts_and_quiz_questions_stay_hidden(self):
        self.set_monitor(True)
        self.login(self.person)
        people = self.client.get(reverse("apex-admin-registrations"))
        self.assertNotContains(people, "example.com")
        self.assertNotContains(people, self.other.mobile)
        quizzes = self.client.get(reverse("apex-admin-quizzes"))
        self.assertNotContains(quizzes, "Secret question")
        self.assertEqual(quizzes.data[0]["question_count"], 1)
        self.client.force_authenticate(self.admin)
        self.assertContains(self.client.get(reverse("apex-admin-registrations")), self.other.mobile)
        self.assertContains(self.client.get(reverse("apex-admin-quizzes")), "Secret question")

    def test_nobody_can_make_themselves_a_monitor(self):
        self.assertEqual(self.set_monitor(True, by=self.other.user, person=self.other).status_code, 403)
        newcomer = User.objects.create_user("neha", "neha@example.com", "Pass123!x", name="Neha", phone="9000000004")
        self.client.force_authenticate(newcomer)
        self.client.post(
            reverse("apex-register"),
            {
                "full_name": "Neha", "organization": "KSV", "designation": "Professor", "qualification": "PhD",
                "email": "neha@example.com", "mobile": "9000000004", "is_monitor": True,
            },
            format="json",
        )
        self.client.patch(reverse("profile"), {"is_apex_monitor": True}, format="json")
        self.assertFalse(ApexRegistration.objects.get(user=newcomer).is_monitor)

    def test_changing_the_team_keeps_the_monitor(self):
        self.set_monitor(True)
        self.client.patch(reverse("apex-admin-registration", args=[self.person.id]), {"team": None}, format="json")
        self.person.refresh_from_db()
        self.assertTrue(self.person.is_monitor)
