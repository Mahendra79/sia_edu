from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from apex import phase_run
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexRegistration
from apex.progress import today

BACK = {"U": "D", "D": "U", "L": "R", "R": "L"}


def best_route(task) -> str:
    place = phase_run.room(task["level"], *task["flip"])
    return "".join(phase_run.shortest(place, phase_run.start_state(place)))


def detour(task) -> str:
    """Two moves that step onto an empty floor tile next to the start and back."""
    place = phase_run.room(task["level"], *task["flip"])
    for move in phase_run.STEPS:
        state = phase_run.step(place, phase_run.start_state(place), move)
        if state and place["tiles"][state[0]] == ".":
            return move + BACK[move]
    raise AssertionError("no free tile next to the start")


class PhaseRunRoomTests(APITestCase):
    def test_every_room_can_be_solved_in_the_listed_number_of_moves_mirrored_or_not(self):
        self.assertEqual(len(phase_run.FEWEST_MOVES), phase_run.TASK_COUNT)
        self.assertEqual(len(phase_run.INTROS), phase_run.TASK_COUNT)
        for level, layout in enumerate(phase_run.LEVELS):
            rows = layout["map"]
            self.assertEqual(len({len(row) for row in rows}), 1, layout["name"])
            self.assertEqual(("".join(rows).count("P"), "".join(rows).count("E")), (1, 1), layout["name"])
            for flip in ((False, False), (True, False), (False, True), (True, True)):
                place = phase_run.room(level, *flip)
                route = phase_run.shortest(place, phase_run.start_state(place))
                self.assertEqual(len(route), phase_run.FEWEST_MOVES[level], layout["name"])

    def test_gates_turn_the_bloch_sphere_as_expected(self):
        gates = phase_run.GATES
        self.assertEqual((gates["X"]["0"], gates["H"]["0"], gates["S"]["+"], gates["A"]["+"]), ("1", "+", "i", "j"))
        self.assertEqual((gates["B"]["0"], gates["C"]["0"], gates["D"]["+"]), ("j", "+", "i"))
        for gate in gates.values():
            self.assertEqual(sorted(gate.values()), sorted(phase_run.VECTORS))

    def test_points_round_half_up_as_the_page_does(self):
        # The page shows Math.round(100 * fewest / steps) / 100 the moment a room is cleared.
        cases = {(10, 10): 1, (10, 16): 0.63, (29, 40): 0.73, (10, 12): 0.83, (9, 100): 0.25}
        for (fewest, steps), points in cases.items():
            self.assertEqual(phase_run.worth({"fewest": fewest}, steps), points)

    def test_a_walk_through_a_wall_or_past_the_exit_is_refused(self):
        task = phase_run.make_tasks()[0]
        place = phase_run.room(task["level"], *task["flip"])
        route = best_route(task)
        self.assertEqual(phase_run.walk(place, route)[0], place["end"])
        self.assertIsNone(phase_run.walk(place, route + route[-1]))
        self.assertIsNone(phase_run.walk(place, "U" * 5 + route))
        self.assertIsNone(phase_run.walk(place, "x"))
        self.assertIsNone(phase_run.walk(place, ["U"]))


class PhaseRunChallengeTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000002")
        ApexRegistration.objects.create(
            user=self.user, full_name="Asha", organization="KSV", designation="Professor", qualification="PhD"
        )
        # Added by the migration, locked, for day 3.
        self.challenge = ApexChallenge.objects.get(kind=phase_run.KIND)
        self.assertEqual(
            (self.challenge.date.isoformat(), self.challenge.is_active, self.challenge.duration_minutes),
            ("2026-12-16", False, 20),
        )
        self.url = reverse("apex-challenge", args=[self.challenge.id])
        self.client.force_authenticate(self.user)

    def unlock(self):
        self.challenge.date = today()
        self.challenge.is_active = True
        self.challenge.save()

    def start(self):
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, 200)
        return ApexChallengeAttempt.objects.get(id=response.data["id"])

    def play(self, attempt, action, task, moves=None):
        url = reverse("apex-challenge-attempt", args=[attempt.id])
        return self.client.post(url, {"action": action, "task": task, "moves": moves}, format="json")

    def test_it_stays_locked_until_an_admin_unlocks_it(self):
        self.assertEqual(self.client.post(self.url).status_code, 403)
        self.unlock()
        self.assertEqual(self.client.post(self.url).status_code, 200)

    def test_the_page_gets_every_room_at_the_start(self):
        self.unlock()
        attempt = self.start()
        data = self.client.get(self.url).data["attempt"]
        self.assertEqual((data["total"], len(data["rooms"])), (phase_run.TASK_COUNT, phase_run.TASK_COUNT))
        first = data["rooms"][0]
        self.assertEqual((first["name"], first["goal"], first["fewest"]), ("The First Flip", "1", 9))
        self.assertEqual(first["map"], phase_run.room(0, *attempt.tasks[0]["flip"])["rows"])
        self.assertEqual(data["task"]["number"], 1)

    def test_each_room_is_saved_and_the_next_one_starts(self):
        self.unlock()
        attempt = self.start()
        data = self.play(attempt, "room", 1, best_route(attempt.tasks[0])).data
        self.assertEqual((data["solved"], data["task"]["number"], data["done"]), (1, 2, [1]))
        # A repeated request names a room that is over, and changes nothing.
        self.assertEqual(self.play(attempt, "room", 1, best_route(attempt.tasks[0])).data["task"]["number"], 2)
        attempt.refresh_from_db()
        data = self.play(attempt, "room", 2, detour(attempt.tasks[1]) + best_route(attempt.tasks[1])).data
        self.assertEqual(data["done"], [1, 0.83])
        # A route that does not reach the exit counts as skipped.
        data = self.play(attempt, "room", 3, "R").data
        self.assertEqual((data["done"][2], data["task"]["number"]), (0, 4))
        data = self.play(attempt, "room", 4, None).data
        self.assertEqual((data["done"][3], data["task"]["number"]), (0, 5))

    def test_the_last_room_finishes_the_run(self):
        self.unlock()
        attempt = self.start()
        for number in range(1, phase_run.TASK_COUNT):
            self.play(attempt, "room", number, None)
        attempt.refresh_from_db()
        data = self.play(attempt, "room", phase_run.TASK_COUNT, best_route(attempt.tasks[-1])).data
        self.assertTrue(data["finished"])
        self.assertEqual(data["solved"], 1)
        last = data["tasks"][-1]
        self.assertEqual((last["name"], last["steps"], last["fewest"], last["points"]), ("The Final Vault", 42, 42, 1))
        self.assertEqual([task["solved"] for task in data["tasks"]].count(True), 1)

    def test_a_skipped_last_room_also_finishes_the_run(self):
        self.unlock()
        attempt = self.start()
        for number in range(1, phase_run.TASK_COUNT + 1):
            data = self.play(attempt, "room", number, None).data
        self.assertEqual((data["finished"], data["solved"]), (True, 0))
