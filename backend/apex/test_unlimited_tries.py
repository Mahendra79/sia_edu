from datetime import timedelta

from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from apex import phase_run
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexRegistration
from apex.progress import today


class UnlimitedTriesTests(APITestCase):
    """After the first run, more runs are practice: played in full but never scored."""

    def setUp(self):
        self.user = User.objects.create_user("ravi", "ravi@example.com", "Pass123!x", name="Ravi", phone="9000000003")
        ApexRegistration.objects.create(
            user=self.user, full_name="Ravi", organization="KSV", designation="Professor", qualification="PhD"
        )
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000004", is_staff=True
        )
        self.challenge = ApexChallenge.objects.get(kind=phase_run.KIND)
        self.challenge.date = today()
        self.challenge.is_active = True
        self.challenge.save()
        self.url = reverse("apex-challenge", args=[self.challenge.id])
        self.client.force_authenticate(self.user)

    def play(self, attempt_id, rooms):
        """Clears the first `rooms` rooms with their shortest route, then finishes."""
        for number in range(1, rooms + 1):
            attempt = ApexChallengeAttempt.objects.get(id=attempt_id)
            task = attempt.tasks[attempt.current]
            place = phase_run.room(task["level"], *task["flip"])
            route = "".join(phase_run.shortest(place, phase_run.start_state(place)))
            self.client.post(
                reverse("apex-challenge-attempt", args=[attempt_id]),
                {"action": "room", "task": number, "moves": route},
                format="json",
            )
        return self.client.post(
            reverse("apex-challenge-attempt", args=[attempt_id]), {"action": "finish"}, format="json"
        ).data

    def switch(self, on):
        self.challenge.unlimited_tries = on
        self.challenge.save()

    def test_with_the_switch_off_a_finished_run_cannot_be_played_again(self):
        first = self.client.post(self.url).data
        result = self.play(first["id"], 2)
        self.assertFalse(result["can_play_again"])
        again = self.client.post(self.url).data
        self.assertEqual((again["id"], again["finished"], again["solved"]), (first["id"], True, 2))
        self.assertEqual(ApexChallengeAttempt.objects.count(), 1)

    def test_turning_the_switch_on_keeps_the_saved_score_and_later_runs_are_not_saved(self):
        first = self.client.post(self.url).data
        self.play(first["id"], 2)
        self.switch(True)
        # Nothing was deleted by the switch.
        self.assertEqual(self.client.get(self.url).data["attempt"]["solved"], 2)

        practice = self.client.post(self.url).data
        self.assertNotEqual(practice["id"], first["id"])
        self.assertEqual((practice["practice"], practice["finished"]), (True, False))
        result = self.play(practice["id"], 5)
        self.assertEqual((result["practice"], result["solved"], result["can_play_again"]), (True, 5, True))

        # The saved score, the results table and the portal card all still show the first run.
        page = self.client.get(self.url).data
        self.assertEqual((page["attempt"]["id"], page["attempt"]["solved"], page["challenge"]["attempt"]["solved"]),
                         (first["id"], 2, 2))
        self.client.force_authenticate(self.admin)
        rows = self.client.get(reverse("apex-admin-challenge-results", args=[self.challenge.id])).data
        self.assertEqual([(row["id"], row["solved"]) for row in rows], [(first["id"], 2)])
        self.client.force_authenticate(self.user)

        # As often as they like: each new practice run replaces the last one.
        second = self.client.post(self.url).data
        self.assertEqual((second["practice"], second["finished"]), (True, False))
        self.assertEqual(ApexChallengeAttempt.objects.filter(is_practice=True).count(), 1)
        self.assertEqual(ApexChallengeAttempt.objects.get(is_practice=False).solved, 2)

    def test_a_first_run_with_the_switch_on_is_the_one_that_counts(self):
        self.switch(True)
        first = self.client.post(self.url).data
        self.assertFalse(first["practice"])
        self.assertEqual(self.play(first["id"], 1)["solved"], 1)
        self.client.post(self.url)
        self.assertEqual(ApexChallengeAttempt.objects.get(is_practice=False).solved, 1)

    def test_no_practice_once_the_challenge_is_locked(self):
        self.switch(True)
        first = self.client.post(self.url).data
        self.play(first["id"], 1)
        self.challenge.is_active = False
        self.challenge.save()
        again = self.client.post(self.url).data
        self.assertEqual((again["id"], again["can_play_again"]), (first["id"], False))
        self.assertFalse(ApexChallengeAttempt.objects.filter(is_practice=True).exists())

    def test_a_missed_challenge_can_still_be_played_and_practised_on_a_later_day(self):
        self.switch(True)
        self.challenge.date = today() - timedelta(days=1)
        self.challenge.save()
        page = self.client.get(self.url).data
        self.assertTrue(page["challenge"]["available"])
        first = self.client.post(self.url).data
        self.assertEqual((first["practice"], first["finished"]), (False, False))
        self.assertTrue(self.play(first["id"], 1)["can_play_again"])
        self.assertTrue(self.client.post(self.url).data["practice"])
        self.assertEqual(ApexChallengeAttempt.objects.get(is_practice=False).solved, 1)

    def test_allow_retake_lets_the_next_run_replace_the_saved_score(self):
        self.switch(True)
        first = self.client.post(self.url).data
        self.play(first["id"], 1)
        practice = self.client.post(self.url).data
        self.assertTrue(practice["practice"])

        self.client.force_authenticate(self.admin)
        reset = self.client.delete(reverse("apex-admin-challenge-attempt", args=[first["id"]]))
        self.assertEqual(reset.status_code, 204)
        self.assertFalse(ApexChallengeAttempt.objects.exists())

        self.client.force_authenticate(self.user)
        retake = self.client.post(self.url).data
        self.assertFalse(retake["practice"])
        self.play(retake["id"], 4)
        self.assertEqual(self.client.get(self.url).data["attempt"]["solved"], 4)
