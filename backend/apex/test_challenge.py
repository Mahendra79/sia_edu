from datetime import timedelta

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from apex import qubit_target
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexExplore, ApexExploreOpen, ApexRegistration
from apex.progress import participant_progress


class QubitTargetTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000001", is_staff=True
        )
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000002")
        self.registration = ApexRegistration.objects.create(
            user=self.user, full_name="Asha", organization="KSV", designation="Professor", qualification="PhD"
        )
        self.explore = ApexExplore.objects.create(title="Lab", link="https://example.com")
        ApexExploreOpen.objects.create(registration=self.registration, explore=self.explore)
        # Added by the migration, so it is ready for participants without any setup.
        self.challenge = ApexChallenge.objects.get(kind=qubit_target.KIND)
        self.challenge.is_active = True
        self.challenge.save()
        self.url = reverse("apex-challenge", args=[self.challenge.id])
        self.client.force_authenticate(self.user)

    def start(self):
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, 200)
        return ApexChallengeAttempt.objects.get(id=response.data["id"])

    def play(self, attempt, action, task, gates=None):
        url = reverse("apex-challenge-attempt", args=[attempt.id])
        return self.client.post(url, {"action": action, "task": task, "gates": gates or []}, format="json")

    def rewind(self, attempt, **delta):
        """Make the current task look as if it had started earlier."""
        attempt.refresh_from_db()
        attempt.task_started_at -= timedelta(**delta)
        attempt.save()

    def test_tasks_are_easy_then_hard_jumbled_and_solvable(self):
        orders = set()
        for _ in range(25):
            tasks = qubit_target.make_tasks()
            levels = [task["level"] for task in tasks]
            orders.add(tuple(levels))
            self.assertEqual((sorted(levels[:3]), sorted(levels[3:])), ([0, 1, 2], [3, 4, 5, 6]))
            for task in tasks:
                low, high = qubit_target.LEVELS[task["level"]]["gates"]
                self.assertTrue(low <= len(task["path"]) <= high)
                self.assertTrue(qubit_target.is_solved(task, task["path"]))
                self.assertFalse(qubit_target.is_solved(task, []))
        self.assertGreater(len(orders), 5)

    def test_only_solved_tasks_count_towards_score_and_time(self):
        attempt = self.start()
        self.rewind(attempt, minutes=2)
        data = self.play(attempt, "solve", 1, attempt.tasks[0]["path"]).data
        self.assertEqual((data["solved"], data["task"]["solved"]), (1, True))
        self.play(attempt, "next", 1)
        self.rewind(attempt, minutes=3)
        self.play(attempt, "next", 2)  # skipped: its three minutes do not count
        self.rewind(attempt, minutes=5)
        self.play(attempt, "solve", 3, attempt.tasks[2]["path"])
        data = self.play(attempt, "finish", 3).data
        self.assertEqual((data["finished"], data["solved"], data["total"]), (True, 2, 7))
        self.assertAlmostEqual(data["time_seconds"], 420, delta=3)
        self.assertEqual([task["solved"] for task in data["tasks"]], [True, False, True] + [False] * 4)
        self.assertEqual(self.client.post(self.url).data["finished"], True)

    def test_wrong_or_repeated_moves_change_nothing_and_answers_stay_secret(self):
        attempt = self.start()
        self.assertEqual(self.play(attempt, "solve", 1, []).status_code, 400)
        self.assertEqual(self.play(attempt, "solve", 1, ["Q"]).status_code, 400)
        self.assertEqual(self.play(attempt, "next", 5).data["task"]["number"], 1)
        data = self.client.get(self.url).data
        self.assertNotIn("path", str(data))
        self.assertIsNone(data["attempt"]["task"]["best"])
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.play(attempt, "finish", 1).status_code, 404)

    def test_time_limit_ends_the_challenge_and_keeps_solved_tasks(self):
        attempt = self.start()
        self.play(attempt, "solve", 1, attempt.tasks[0]["path"])
        self.play(attempt, "next", 1)
        ApexChallengeAttempt.objects.update(deadline=timezone.now() - timedelta(minutes=1))
        data = self.play(attempt, "solve", 2, attempt.tasks[1]["path"]).data
        self.assertEqual((data["finished"], data["solved"]), (True, 1))

    def test_solving_the_last_task_finishes(self):
        attempt = self.start()
        for number, task in enumerate(attempt.tasks, start=1):
            data = self.play(attempt, "solve", number, task["path"]).data
            if number < 7:
                self.play(attempt, "next", number)
        self.assertEqual((data["finished"], data["solved"]), (True, 7))

    def test_active_box_locks_and_unlocks(self):
        portal = lambda: self.client.get(reverse("apex-portal")).data["challenges"]  # noqa: E731
        detail = reverse("apex-admin-challenge", args=[self.challenge.id])

        def set_active(value):
            self.client.force_authenticate(self.admin)
            response = self.client.patch(detail, {"is_active": value}, format="json")
            self.assertEqual((response.status_code, response.data["is_active"]), (200, value))
            self.client.force_authenticate(self.user)

        self.challenge.description = "Secret text"
        self.challenge.save()
        set_active(False)
        data = portal()
        self.assertEqual((data["unlocked"], data["items"][0]["available"]), (False, False))
        self.assertNotIn("Secret", str(data))
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.client.post(self.url).status_code, 403)

        ApexExploreOpen.objects.all().delete()  # explores no longer matter
        set_active(True)
        data = portal()
        self.assertTrue(data["unlocked"] and data["items"][0]["available"])
        self.start()
        # Locking it again does not stop someone who is already playing.
        set_active(False)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertFalse(portal()["items"][0]["attempt"]["finished"])

    def test_admin_sees_results_resets_and_can_replay_without_being_listed(self):
        attempt = self.start()
        self.play(attempt, "solve", 1, attempt.tasks[0]["path"])
        self.play(attempt, "finish", 1)
        stats = participant_progress([self.registration])[self.registration.id]
        self.assertEqual((stats["challenge_solved"], stats["challenge_possible"]), (1, 7))
        results = reverse("apex-admin-challenge-results", args=[self.challenge.id])
        self.assertEqual(self.client.get(results).status_code, 403)

        self.client.force_authenticate(self.admin)
        for _ in range(2):
            mine = self.client.post(self.url).data
            self.assertFalse(mine["finished"])
            self.client.post(reverse("apex-challenge-attempt", args=[mine["id"]]), {"action": "finish"}, format="json")
        rows = self.client.get(results).data
        self.assertEqual([(row["full_name"], row["solved"], len(row["tasks"])) for row in rows], [("Asha", 1, 7)])
        self.client.delete(reverse("apex-admin-challenge-attempt", args=[attempt.id]))
        self.assertEqual(self.client.get(results).data, [])
