from datetime import timedelta

from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexDuelMatch, ApexRegistration, ApexTeam
from apex.progress import participant_progress, today


class DuelTests(APITestCase):
    def setUp(self):
        self.challenge = ApexChallenge.objects.create(
            title="Duel", kind="quantum_core", is_active=True, date=today()
        )
        self.url = reverse("apex-duel", args=[self.challenge.id])
        self.red = ApexTeam.objects.create(name="Red")
        self.blue = ApexTeam.objects.create(name="Blue")
        self.people = {}
        for number, (name, team) in enumerate([("asha", self.red), ("ravi", self.red), ("mina", self.blue)]):
            user = User.objects.create_user(
                name, f"{name}@example.com", "Pass123!x", name=name.title(), phone=f"900000000{number}"
            )
            ApexRegistration.objects.create(
                user=user, full_name=name.title(), organization="KSV", designation="Professor", team=team
            )
            self.people[name] = user
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000099", is_staff=True
        )

    def act(self, name, action="sync", **data):
        self.client.force_authenticate(self.people[name])
        response = self.client.post(self.url, {"action": action, **data}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def pair(self):
        self.assertEqual(self.act("asha", "start")["status"], "waiting")
        return self.act("mina", "start")

    def test_same_team_waits_and_other_team_is_paired(self):
        self.act("asha", "start")
        self.assertEqual(self.act("ravi", "start")["status"], "waiting")
        state = self.act("mina", "start")
        self.assertEqual(state["status"], "playing")
        self.assertEqual({player["name"] for player in state["players"]}, {"Asha", "Mina"})
        self.assertEqual(self.act("asha")["status"], "playing")
        self.assertEqual(self.act("ravi")["status"], "waiting")
        self.assertNotEqual(state["players"][0]["color"], state["players"][1]["color"])

    def test_two_waiting_players_meet_on_their_next_sync(self):
        self.act("asha", "start")
        # Mina's row is made as if the two pressed Start at the same moment.
        ApexDuelMatch.objects.create(challenge=self.challenge, player0=self.people["mina"], seen0=ApexDuelMatch.objects.get().seen0)
        ApexChallengeAttempt.objects.create(
            user=self.people["mina"], challenge=self.challenge, tasks=[{"level": 0, "solved": False, "points": 0,
            "seconds": 0, "possible": 50, "match": ApexDuelMatch.objects.last().id}],
            started_at=ApexDuelMatch.objects.get(player0=self.people["asha"]).created_at,
            task_started_at=ApexDuelMatch.objects.get(player0=self.people["asha"]).created_at,
            deadline=ApexDuelMatch.objects.get(player0=self.people["asha"]).created_at + timedelta(days=1),
        )
        self.assertEqual(self.act("asha")["status"], "waiting")
        self.assertEqual(self.act("mina")["status"], "playing")
        self.assertEqual(ApexDuelMatch.objects.count(), 1)

    def test_lower_score_moves_first(self):
        other = ApexChallenge.objects.create(title="Old", kind="hidden_qubit", is_active=True, date=today())
        now = ApexDuelMatch().created_at
        ApexChallengeAttempt.objects.create(
            user=self.people["asha"], challenge=other, finished_at=now, started_at=now, task_started_at=now,
            deadline=now, tasks=[{"level": 0, "solved": True, "points": 1, "seconds": 5}],
        )
        state = self.pair()
        self.assertEqual(state["players"][0]["name"], "Mina")
        self.assertEqual(state["seat"], 0)

    def test_moves_are_kept_in_order_and_agreed_win_scores_fifty(self):
        state = self.pair()
        mover = "mina" if state["seat"] == 0 else "asha"
        other = "asha" if mover == "mina" else "mina"
        self.act(mover, "move", n=0, move=[76, 58, 0, None])
        self.act(mover, "move", n=0, move=[75, 57, 0, None])  # a repeat changes nothing
        seen = self.act(other, since=0)
        self.assertEqual(seen["moves"], [[76, 58, 0, None, 0]])
        self.act(other, "move", n=1, move=[4, 22, 0, None])
        self.assertEqual(self.act(mover, since=1)["moves"], [[4, 22, 0, None, 1]])
        self.act(mover, "report", winner=0, moves=2, reason="target")
        self.assertEqual(self.act(other)["status"], "playing")
        result = self.act(other, "report", winner=0, moves=2, reason="target")["result"]
        self.assertEqual((result["result"], result["moves"]), ("loss", [1, 1]))
        winner = ApexChallengeAttempt.objects.get(user=self.people[mover])
        loser = ApexChallengeAttempt.objects.get(user=self.people[other])
        self.assertEqual((winner.solved, winner.possible, loser.solved), (50, 50, 0))
        registration = ApexRegistration.objects.get(user=self.people[mover])
        stats = participant_progress([registration])[registration.id]
        self.assertEqual((stats["challenge_solved"], stats["challenge_possible"]), (50, 50))

    def test_draw_gives_half_and_disagreement_gives_nothing(self):
        self.pair()
        self.act("asha", "report", winner=None, moves=0)
        self.act("mina", "report", winner=None, moves=0)
        self.assertEqual([attempt.solved for attempt in ApexChallengeAttempt.objects.all()], [25, 25])

        ApexChallengeAttempt.objects.all().delete()
        self.pair()
        self.act("asha", "report", winner=0, moves=3)
        self.assertEqual(self.act("mina", "report", winner=1, moves=3)["result"]["result"], "disputed")
        self.assertEqual([attempt.solved for attempt in ApexChallengeAttempt.objects.all()], [0, 0])

    def test_a_player_gone_two_minutes_loses(self):
        self.pair()
        match = ApexDuelMatch.objects.get()
        seat = match.seat_of(self.people["mina"].id)
        setattr(match, "seen0" if seat == 0 else "seen1", match.seen0 - timedelta(minutes=3))
        match.save()
        state = self.act("asha")
        self.assertEqual((state["status"], state["result"]["result"]), ("finished", "win"))
        self.assertEqual(ApexChallengeAttempt.objects.get(user=self.people["asha"]).solved, 50)
        self.assertEqual(self.act("mina")["result"]["result"], "loss")

    def test_admin_lets_a_waiting_player_play_the_computer_and_sees_results(self):
        self.act("asha", "start")
        attempt = ApexChallengeAttempt.objects.get()
        self.client.force_authenticate(self.admin)
        response = self.client.post(reverse("apex-admin-duel-computer", args=[attempt.id]))
        self.assertEqual(response.status_code, 204)
        state = self.act("asha")
        self.assertEqual((state["status"], state["vs_cpu"], state["players"][1]["name"]), ("playing", True, "Computer"))
        self.act("asha", "move", n=0, move=[76, 58, 0, None], side=0)
        self.act("asha", "move", n=1, move=[4, 22, 0, None], side=1)
        self.assertEqual(self.act("asha", "report", winner=0, moves=2)["result"]["points"], 50)
        self.client.force_authenticate(self.admin)
        rows = self.client.get(reverse("apex-admin-challenge-results", args=[self.challenge.id])).data
        self.assertEqual(rows[0]["duel"]["opponent"], "Computer")
        self.assertEqual((rows[0]["solved"], rows[0]["total"], rows[0]["duel"]["result"]), (50, 50, "won"))

    def test_one_game_each_until_retake(self):
        self.pair()
        self.act("asha", "report", winner=None, moves=0)
        self.act("mina", "report", winner=None, moves=0)
        self.assertEqual(self.act("asha", "start")["status"], "finished")
        attempt = ApexChallengeAttempt.objects.get(user=self.people["asha"])
        self.client.force_authenticate(self.admin)
        self.client.delete(reverse("apex-admin-challenge-attempt", args=[attempt.id]))
        self.assertEqual(self.act("asha", "start")["status"], "waiting")

    def test_bad_moves_are_ignored(self):
        self.pair()
        for move in ([1, 2], [100, 1, 0, None], [1, 2, 9, None], ["1", 2, 0, None]):
            self.act("asha", "move", n=0, move=move)
        self.assertEqual(ApexDuelMatch.objects.get().moves, [])
