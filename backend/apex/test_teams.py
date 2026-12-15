from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexChallenge, ApexExplore, ApexQuiz, ApexQuizAttempt, ApexRegistration, ApexTeam
from apex.progress import today


class TeamTests(APITestCase):
    def setUp(self):
        self.admin = self.make_user("boss", is_staff=True)
        # The migration adds one playable challenge; these tests make their own.
        ApexChallenge.objects.all().delete()
        self.people = [self.register(f"p{n}") for n in range(6)]

    def make_user(self, name, **extra):
        self.phone = getattr(self, "phone", 9000000000) + 1
        return User.objects.create_user(
            name, f"{name}@example.com", "Pass123!x", name=name, phone=str(self.phone), **extra
        )

    def register(self, name):
        return ApexRegistration.objects.create(
            user=self.make_user(name),
            full_name=name,
            organization="KSV",
            designation="Professor",
            qualification="PhD",
            mobile="9999999999",
        )

    def portal(self, person):
        self.client.force_authenticate(person.user)
        return self.client.get(reverse("apex-portal")).data

    def assign(self, person, **data):
        self.client.force_authenticate(self.admin)
        return self.client.patch(reverse("apex-admin-registration", args=[person.id]), data, format="json")

    def attempt(self, person, quiz, score, seconds):
        start = timezone.now() - timedelta(minutes=9)
        ApexQuizAttempt.objects.create(
            user=person.user, quiz=quiz, questions=quiz.questions, total=2, score=score,
            started_at=start, deadline=start + timedelta(minutes=10), submitted_at=start + timedelta(seconds=seconds),
        )

    # Teams and roles

    def test_team_has_one_leader_and_only_the_leader_sees_members(self):
        team = ApexTeam.objects.create(name="Alpha")
        first, second, outsider = self.people[:3]
        self.assertEqual(self.assign(first, is_leader=True).status_code, 400)
        self.assign(first, team=team.id, is_leader=True)
        self.assign(second, team=team.id)
        self.assertEqual(self.portal(first)["role"], "leader")
        members = self.portal(first)["team"]["members"]
        self.assertEqual([m["full_name"] for m in members], ["p0", "p1"])
        self.assertNotIn("9999999999", str(members))
        self.assertEqual(self.portal(second)["role"], "participant")
        self.assertNotIn("members", self.portal(second)["team"])
        self.assertEqual(self.portal(second)["team"]["leader"], "p0")
        self.assertIsNone(self.portal(outsider)["team"])

        self.assign(second, is_leader=True)
        self.assertEqual(list(team.members.filter(is_leader=True)), [second])
        self.assign(second, team=None)
        second.refresh_from_db()
        self.assertFalse(second.is_leader)

    def test_deleting_a_team_frees_its_members(self):
        team = ApexTeam.objects.create(name="Alpha")
        self.assign(self.people[0], team=team.id, is_leader=True)
        self.client.delete(reverse("apex-admin-team", args=[team.id]))
        self.people[0].refresh_from_db()
        self.assertEqual((self.people[0].team, self.people[0].is_leader), (None, False))

    def test_auto_teams_balances_by_performance_and_keeps_existing_teams(self):
        quiz = ApexQuiz.objects.create(
            title="Q", date=today(), is_published=True, questions=[{"text": "a", "options": ["1", "2"], "correct": 0}] * 2
        )
        for person, score, seconds in zip(self.people, (2, 2, 1, 1, 0), (60, 90, 60, 90, 30)):
            self.attempt(person, quiz, score, seconds)
        kept = ApexTeam.objects.create(name="Team 1")
        self.assign(self.people[5], team=kept.id)
        self.client.force_authenticate(self.admin)
        url = reverse("apex-admin-teams-auto")
        response = self.client.post(url, {"team_size": 3, "method": "balanced", "pick_leaders": True}, format="json")
        self.assertEqual(response.data, {"teams_created": 2, "people_assigned": 5})
        teams = {t.name: {m.full_name for m in t.members.all()} for t in ApexTeam.objects.all()}
        self.assertEqual(teams, {"Team 1": {"p5"}, "Team 2": {"p0", "p3", "p4"}, "Team 3": {"p1", "p2"}})
        leaders = set(ApexRegistration.objects.filter(is_leader=True).values_list("full_name", flat=True))
        self.assertEqual(leaders, {"p0", "p1"})
        self.assertEqual(self.client.post(url, {"team_size": 3, "method": "random"}, format="json").status_code, 400)

    def test_people_list_reports_score_and_time_and_counts_missed_quizzes(self):
        questions = [{"text": "a", "options": ["1", "2"], "correct": 0}] * 2
        first = ApexQuiz.objects.create(title="1", date=today(), is_published=True, questions=questions)
        ApexQuiz.objects.create(title="2", date=today(), is_published=True, questions=questions)
        self.attempt(self.people[0], first, 2, 75)
        self.client.force_authenticate(self.admin)
        rows = {row["full_name"]: row for row in self.client.get(reverse("apex-admin-registrations")).data}
        self.assertEqual([rows["p0"][k] for k in ("score", "possible", "time_seconds", "quizzes_taken")], [2, 4, 75, 1])
        self.assertEqual([rows["p1"][k] for k in ("score", "possible", "quizzes_taken")], [0, 4, 0])

    # Explore and challenges

    def add_explore(self, **data):
        self.client.force_authenticate(self.admin)
        upload = SimpleUploadedFile("lab.html", "<h1>Bell ψ</h1>".encode())
        return self.client.post(reverse("apex-admin-explores"), {"title": "Lab", "file": upload, **data})

    def test_explore_waits_for_leader_and_opening_is_recorded(self):
        self.assertEqual(self.add_explore().status_code, 201)
        team = ApexTeam.objects.create(name="Alpha")
        person = self.people[0]
        self.assign(person, team=team.id)
        data = self.portal(person)
        self.assertTrue(data["waiting_for_leader"])
        self.assertEqual((data["explores"][0]["available"], data["explores"][0]["url"]), (False, ""))

        self.assign(self.people[1], team=team.id, is_leader=True)
        data = self.portal(person)
        url = data["explores"][0]["url"]
        self.client.force_authenticate(None)
        page = self.client.get(url)
        self.assertIn("Bell ψ", page.content.decode())
        self.assertIn("sandbox", page["Content-Security-Policy"])
        self.assertEqual(self.client.get(url.split("?")[0]).status_code, 403)
        data = self.portal(person)
        self.assertTrue(data["explores"][0]["opened"])
        self.assertFalse(self.portal(self.people[1])["explores"][0]["opened"])

    def test_scheduled_explore_is_hidden_until_its_time_then_opens_without_a_leader(self):
        self.add_explore(opens_at=(timezone.now() + timedelta(hours=1)).isoformat())
        self.assertEqual(self.portal(self.people[0])["explores"], [])
        explore = ApexExplore.objects.get()
        explore.opens_at = timezone.now() - timedelta(minutes=1)
        explore.save()
        self.assertTrue(self.portal(self.people[0])["explores"][0]["available"])

    def test_scheduled_explore_stays_under_its_day_and_is_hidden_before_it(self):
        self.add_explore(opens_at=(timezone.now() + timedelta(days=2)).isoformat())
        self.assertEqual(self.portal(self.people[0])["explores"], [])

        explore = ApexExplore.objects.get()
        explore.opens_at = timezone.now() - timedelta(days=2)
        explore.save()
        portal = self.portal(self.people[0])
        [card] = portal["explores"]
        self.assertEqual(card["date"], today() - timedelta(days=2))
        self.assertTrue(card["available"])
        self.assertIn(card["date"], [day["date"] for day in portal["days"]])
        # It can still be read on a later day.
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(card["url"]).status_code, 200)

    def test_explore_for_one_team_is_hidden_from_others_and_can_be_edited(self):
        team = ApexTeam.objects.create(name="Alpha")
        self.assign(self.people[0], team=team.id, is_leader=True)
        self.add_explore(teams=[team.id])
        self.assertEqual(len(self.portal(self.people[0])["explores"]), 1)
        self.assertEqual(self.portal(self.people[1])["explores"], [])
        self.client.force_authenticate(self.admin)
        url = reverse("apex-admin-explore", args=[ApexExplore.objects.get().id])
        self.assertEqual(self.client.patch(url, {"title": "New", "teams": []}, format="json").status_code, 200)
        self.assertEqual(self.portal(self.people[1])["explores"][0]["title"], "New")

    def test_team_cannot_be_deleted_while_an_explore_is_only_for_it(self):
        team = ApexTeam.objects.create(name="Alpha")
        self.add_explore(teams=[team.id])
        url = reverse("apex-admin-team", args=[team.id])
        self.assertEqual(self.client.delete(url).status_code, 400)
        ApexExplore.objects.get().teams.add(ApexTeam.objects.create(name="Beta"))
        self.assertEqual(self.client.delete(url).status_code, 204)

    def test_explore_validation_and_admin_only(self):
        bad = SimpleUploadedFile("lab.exe", b"x")
        self.assertEqual(self.add_explore(file=bad).status_code, 400)
        self.assertEqual(self.add_explore(link="https://example.com").status_code, 400)
        self.client.force_authenticate(self.people[0].user)
        for name in ("apex-admin-teams", "apex-admin-explores", "apex-admin-challenges", "apex-admin-registrations"):
            self.assertEqual(self.client.get(reverse(name)).status_code, 403)

    def test_challenge_add_edit_delete(self):
        self.client.force_authenticate(self.admin)
        created = self.client.post(reverse("apex-admin-challenges"), {"title": "C1", "description": "Do it"})
        self.assertEqual(created.status_code, 201)
        url = reverse("apex-admin-challenge", args=[created.data["id"]])
        self.assertEqual(self.client.patch(url, {"title": "C2"}).data["title"], "C2")
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertFalse(ApexChallenge.objects.exists())
