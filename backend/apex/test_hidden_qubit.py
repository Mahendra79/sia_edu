import math
from datetime import timedelta

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from apex import hidden_qubit
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexRegistration
from apex.progress import participant_progress, today


class HiddenQubitTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000001", is_staff=True
        )
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000002")
        self.registration = ApexRegistration.objects.create(
            user=self.user, full_name="Asha", organization="KSV", designation="Professor", qualification="PhD"
        )
        # Added by the migration, so it only has to be unlocked.
        self.challenge = ApexChallenge.objects.get(kind=hidden_qubit.KIND)
        self.assertEqual((self.challenge.date.isoformat(), self.challenge.is_active), ("2026-12-15", False))
        self.challenge.date = today()
        self.challenge.is_active = True
        self.challenge.save()
        self.url = reverse("apex-challenge", args=[self.challenge.id])
        self.client.force_authenticate(self.user)

    def start(self):
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, 200)
        return ApexChallengeAttempt.objects.get(id=response.data["id"])

    def play(self, attempt, action, task, choice=None):
        url = reverse("apex-challenge-attempt", args=[attempt.id])
        return self.client.post(url, {"action": action, "task": task, "choice": choice}, format="json").data

    @staticmethod
    def wrong(task, skip=0):
        return [index for index in range(len(task["options"])) if index != task["answer"]][skip]

    def skip_to(self, attempt, number):
        """Solve every case before this one."""
        for index in range(attempt.current, number - 1):
            self.play(attempt, "guess", index + 1, attempt.tasks[index]["answer"])
            self.play(attempt, "next", index + 1)
        attempt.refresh_from_db()

    def test_cases_have_one_clear_answer_that_the_measurements_show(self):
        for _ in range(40):
            tasks = hidden_qubit.make_tasks()
            self.assertEqual(sorted(task["level"] for task in tasks), list(range(10)))
            self.assertEqual([len(task["options"]) for task in tasks], [2, 2, 2, 4, 4, 5, 4, 8, 4, 4])
            for task in tasks:
                self.assertEqual(len(set(task["options"])), len(task["options"]))
                if task["vectors"] is None:
                    kept, errors = (sum(part) for part in zip(*task["samples"]["link"]))
                    rate = int(task["options"][task["answer"]].split("%")[0]) / 100
                    self.assertAlmostEqual(4 * errors / kept, rate, delta=0.1)
                    continue
                shots = task["shots"] * hidden_qubit.PRESSES
                seen = [2 * sum(task["samples"][basis]) / shots - 1 for basis in "XYZ"]
                nearest = min(range(len(task["options"])), key=lambda i: math.dist(seen, task["vectors"][i]))
                self.assertEqual(nearest, task["answer"], task["name"])
                self.assertLessEqual(max(math.hypot(*vector) for vector in task["vectors"]), 1.000001)

    def test_two_options_give_one_try_and_more_options_give_a_half_point_second_try(self):
        attempt = self.start()
        data = self.play(attempt, "guess", 1, self.wrong(attempt.tasks[0]))
        self.assertEqual((data["task"]["closed"], data["task"]["solved"], data["solved"]), (True, False, 0))
        self.assertEqual(data["task"]["answer"], attempt.tasks[0]["answer"])
        # A closed case takes no more guesses.
        self.assertEqual(self.play(attempt, "guess", 1, attempt.tasks[0]["answer"])["solved"], 0)
        self.play(attempt, "next", 1)
        attempt.refresh_from_db()
        self.skip_to(attempt, 4)

        task = attempt.tasks[3]
        data = self.play(attempt, "guess", 4, self.wrong(task))["task"]
        self.assertEqual((data["closed"], data["tries_left"], data["worth"]), (False, 1, 0.5))
        # Sending the same guess again, as after a lost reply, does not use the second try.
        self.assertEqual(self.play(attempt, "guess", 4, self.wrong(task))["task"]["tries_left"], 1)
        data = self.play(attempt, "guess", 4, task["answer"])
        self.assertEqual((data["solved"], data["task"]["points"]), (2.5, 0.5))
        self.play(attempt, "next", 4)

        task = attempt.tasks[4]
        self.play(attempt, "guess", 5, self.wrong(task))
        data = self.play(attempt, "guess", 5, self.wrong(task, 1))
        self.assertEqual((data["solved"], data["task"]["closed"], data["task"]["points"]), (2.5, True, 0))

    def test_only_the_current_answer_is_sent_and_bad_moves_change_nothing(self):
        attempt = self.start()
        data = self.client.get(self.url).data["attempt"]
        task = data["task"]
        # The page marks guesses itself, so it gets the answer, but only for the case in play.
        self.assertEqual(task["answer"], attempt.tasks[0]["answer"])
        self.assertNotIn("tasks", data)
        self.assertNotIn("hint", task)
        for choice in (None, -1, 99, "0", True, [0]):
            self.assertEqual(self.play(attempt, "guess", 1, choice)["task"]["guesses"], [])
        self.assertEqual(self.play(attempt, "next", 1)["task"]["number"], 1)  # no skipping
        self.assertEqual(self.play(attempt, "guess", 5, 0)["task"]["guesses"], [])
        self.assertEqual(self.play(attempt, "solve", 1)["solved"], 0)

    def test_there_is_no_hint(self):
        attempt = self.start()
        before = self.client.get(self.url).data["attempt"]["remaining_seconds"]
        data = self.play(attempt, "hint", 1)
        self.assertEqual(data["task"]["worth"], 1)
        self.assertAlmostEqual(self.client.get(self.url).data["attempt"]["remaining_seconds"], before, delta=3)
        self.assertEqual(self.play(attempt, "guess", 1, attempt.tasks[0]["answer"])["solved"], 1)

    def test_leaving_twice_finishes_the_challenge(self):
        attempt = self.start()
        data = self.play_leave(attempt, 1)
        self.assertEqual((data["finished"], data["leave_count"], data["max_leaves"]), (False, 1, 2))
        self.assertEqual(self.play_leave(attempt, 1)["leave_count"], 1)  # a repeated request counts once
        data = self.play_leave(attempt, 2)
        self.assertEqual((data["finished"], data["leave_count"]), (True, 2))
        self.assertEqual(self.play(attempt, "guess", 1, attempt.tasks[0]["answer"])["solved"], 0)

    def test_reopening_a_running_challenge_counts_as_leaving(self):
        attempt = self.start()
        self.assertEqual(self.client.post(self.url).data["leave_count"], 0)  # a repeat right after the start
        ApexChallengeAttempt.objects.filter(id=attempt.id).update(started_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.client.post(self.url).data["leave_count"], 1)
        self.assertEqual(self.client.post(self.url).data["finished"], True)

    def play_leave(self, attempt, count):
        url = reverse("apex-challenge-attempt", args=[attempt.id])
        return self.client.post(url, {"action": "leave", "leave_count": count}, format="json").data

    def test_a_finished_run_keeps_only_what_results_need(self):
        attempt = self.start()
        self.play(attempt, "guess", 1, attempt.tasks[0]["answer"])
        self.play_leave(attempt, 2)  # leaving twice finishes it
        attempt.refresh_from_db()
        self.assertTrue(all(key not in task for task in attempt.tasks for key in hidden_qubit.PLAY_ONLY))
        data = self.client.get(self.url).data["attempt"]
        self.assertEqual((data["finished"], data["solved"]), (True, 1))
        self.assertEqual(data["tasks"][0]["answer"], attempt.tasks[0]["options"][attempt.tasks[0]["answer"]])
        self.assertTrue(data["tasks"][0]["why"])

    def test_full_run_finishes_with_a_review_and_cannot_be_played_again(self):
        attempt = self.start()
        self.skip_to(attempt, 10)
        data = self.play(attempt, "guess", 10, attempt.tasks[9]["answer"])
        self.assertEqual((data["finished"], data["solved"], data["total"]), (True, 10, 10))
        self.assertEqual(data["tasks"][9]["answer"], attempt.tasks[9]["options"][attempt.tasks[9]["answer"]])
        self.assertEqual(self.client.post(self.url).data["finished"], True)
        stats = participant_progress([self.registration])[self.registration.id]
        self.assertEqual((stats["challenge_solved"], stats["challenge_possible"]), (10, 10))

    def test_time_limit_and_refresh(self):
        attempt = self.start()
        self.play(attempt, "guess", 1, attempt.tasks[0]["answer"])
        again = self.client.post(self.url).data  # opening it again continues the same run
        self.assertEqual((again["id"], again["solved"]), (attempt.id, 1))
        ApexChallengeAttempt.objects.update(deadline=timezone.now() - timedelta(minutes=1))
        data = self.play(attempt, "next", 1)
        self.assertEqual((data["finished"], data["solved"]), (True, 1))

    def test_date_keeps_it_locked_and_decides_the_day_it_counts_for(self):
        self.challenge.date = today() + timedelta(days=1)
        self.challenge.save()
        cards = self.client.get(reverse("apex-portal")).data["challenges"]["items"]
        self.assertNotIn(self.challenge.id, [card["id"] for card in cards])
        self.assertEqual(self.client.post(self.url).status_code, 403)

        # Start it on its assigned day. A started run remains valid if midnight passes,
        # and the card with its result stays listed under that day.
        self.challenge.date = today()
        self.challenge.save()
        attempt = self.start()
        self.challenge.date = today() - timedelta(days=2)
        self.challenge.save()
        cards = self.client.get(reverse("apex-portal")).data["challenges"]["items"]
        [card] = [card for card in cards if card["id"] == self.challenge.id]
        self.assertEqual((card["date"], card["available"]), (self.challenge.date, True))
        self.play(attempt, "guess", 1, attempt.tasks[0]["answer"])
        days = participant_progress([self.registration])[self.registration.id]["days"]
        self.assertEqual(days[self.challenge.date.isoformat()]["challenge_solved"], 1)

    def test_admin_results_show_points(self):
        attempt = self.start()
        self.skip_to(attempt, 4)  # the fourth case has four options, so a second guess is allowed
        self.play(attempt, "guess", 4, self.wrong(attempt.tasks[3]))
        self.play(attempt, "guess", 4, attempt.tasks[3]["answer"])
        self.client.force_authenticate(self.admin)
        row = self.client.get(reverse("apex-admin-challenge-results", args=[self.challenge.id])).data[0]
        self.assertEqual((row["solved"], row["total"], len(row["tasks"])), (3.5, 10, 10))
        self.assertEqual(row["tasks"][attempt.tasks[3]["level"]]["points"], 0.5)
