from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexActivity, ApexActivityChunk, ApexProgram, ApexQuiz, ApexQuizAttempt, ApexRegistration
from apex.views import _today

QUESTIONS = [
    {"text": "Q1", "options": ["a", "b", "c", "d"], "correct": 1},
    {"text": "Q2", "options": ["a", "b", "c", "d"], "correct": 3},
]
DETAILS = {"full_name": "Asha Rao", "organization": "KSV", "designation": "Professor", "qualification": "PhD"}


class ApexTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000001")
        self.other = User.objects.create_user("ravi", "ravi@example.com", "Pass123!x", name="Ravi", phone="9000000002")
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000003", is_staff=True
        )
        self.today = _today()

    def register(self, user=None):
        return ApexRegistration.objects.create(user=user or self.user, **DETAILS)

    def quiz(self, **kwargs):
        # Fixed order, so the tests can answer by position. Jumbled quizzes have their own test.
        defaults = {"title": "Day quiz", "date": self.today, "questions": QUESTIONS, "is_published": True, "jumbled": False}
        return ApexQuiz.objects.create(**{**defaults, **kwargs})

    def start(self, quiz):
        return self.client.post(reverse("apex-quiz", args=[quiz.id]))

    # Registration

    def test_program_is_public_but_registration_needs_login(self):
        self.assertFalse(self.client.get(reverse("apex-program")).data["is_registered"])
        self.assertEqual(self.client.post(reverse("apex-register"), DETAILS).status_code, 401)

    def test_register_requires_three_fields_and_leaves_contact_optional(self):
        self.client.force_authenticate(self.user)
        for field in DETAILS:
            response = self.client.post(reverse("apex-register"), {**DETAILS, field: "  "})
            self.assertEqual(response.status_code, 400)
            self.assertIn(field, response.data)
        self.assertEqual(self.client.post(reverse("apex-register"), {**DETAILS, "mobile": "12"}).status_code, 400)
        self.assertEqual(self.client.get(reverse("apex-portal")).status_code, 403)
        self.assertEqual(self.client.post(reverse("apex-register"), DETAILS).status_code, 201)
        self.assertEqual(self.client.post(reverse("apex-register"), DETAILS).status_code, 409)
        self.assertEqual(self.client.get(reverse("apex-portal")).status_code, 200)

    def test_closed_registration_is_refused(self):
        ApexProgram.load()
        ApexProgram.objects.update(registration_open=False)
        self.client.force_authenticate(self.user)
        response = self.client.post(reverse("apex-register"), DETAILS)
        self.assertEqual(response.status_code, 400)
        self.assertIn("closed right now", response.data["detail"])
        self.assertFalse(ApexRegistration.objects.exists())

    def test_admin_switches_registration_without_touching_other_details(self):
        ApexProgram.load()
        ApexProgram.objects.update(venue="Main hall")
        switch = {"registration_open": False}
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.patch(reverse("apex-admin-program"), switch, format="json").status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(reverse("apex-admin-program"), switch, format="json").status_code, 200)
        program = self.client.get(reverse("apex-program")).data
        self.assertEqual((program["registration_open"], program["venue"]), (False, "Main hall"))
        self.client.patch(reverse("apex-admin-program"), {"registration_open": True}, format="json")
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post(reverse("apex-register"), DETAILS).status_code, 201)

    # Portal

    def test_portal_lists_program_days_and_hides_drafts_and_future_items(self):
        ApexProgram.load()
        tomorrow = self.today + timedelta(days=1)
        ApexProgram.objects.update(start_date=self.today, end_date=self.today + timedelta(days=2))
        self.register()
        shown = self.quiz()
        self.quiz(title="draft", is_published=False)
        future = self.quiz(title="future", date=tomorrow)
        ApexActivity.objects.create(title="later", date=tomorrow, kind="pdf", link="https://example.com")
        self.client.force_authenticate(self.user)
        days = self.client.get(reverse("apex-portal")).data["days"]
        self.assertEqual(len(days), 3)
        self.assertEqual([q["id"] for q in days[0]["quizzes"]], [shown.id])
        self.assertEqual(days[1]["quizzes"] + days[1]["activities"], [])
        self.assertEqual(self.start(future).status_code, 404)

    # Quiz

    def test_quiz_runs_once_and_never_reveals_answers(self):
        self.register()
        quiz = self.quiz(duration_minutes=10)
        self.client.force_authenticate(self.user)
        started = self.start(quiz).data
        self.assertNotIn("correct", str(started))
        self.assertTrue(590 < started["remaining_seconds"] <= 600)
        url = reverse("apex-attempt", args=[started["id"]])
        self.client.put(url, {"answers": {"0": 1, "1": 99, "7": 0}}, format="json")
        self.assertEqual(self.start(quiz).data["answers"], {"0": 1})

        result = self.client.post(url, {"answers": {"0": 1, "1": 0}}, format="json").data
        self.assertEqual((result["score"], result["total"], result["answered"]), (1, 2, 2))
        again = self.client.post(url, {"answers": {"0": 1, "1": 3}}, format="json").data
        self.assertEqual(again["score"], 1)
        self.assertTrue(self.start(quiz).data["submitted"])
        self.assertEqual(ApexQuizAttempt.objects.count(), 1)

    def test_jumbled_quiz_is_graded_and_reviewed_in_each_persons_order(self):
        questions = [{"text": f"Q{n}", "options": [f"{n}{c}" for c in "abcd"], "correct": n % 4} for n in range(12)]
        quiz = self.quiz(questions=questions, jumbled=True, show_answers=True)
        right = {q["text"]: q["options"][q["correct"]] for q in questions}
        self.register()
        self.client.force_authenticate(self.user)
        started = self.start(quiz).data
        self.assertNotIn("correct", str(started))
        self.assertEqual(sorted(q["text"] for q in started["questions"]), sorted(right))
        # A page reload gets the same order back.
        self.assertEqual(self.start(quiz).data["questions"], started["questions"])
        # Answer all right except the first question, by the option text shown to this person.
        answers = {str(i): q["options"].index(right[q["text"]]) for i, q in enumerate(started["questions"])}
        answers["0"] = (answers["0"] + 1) % 4
        result = self.client.post(reverse("apex-attempt", args=[started["id"]]), {"answers": answers}, format="json").data
        self.assertEqual((result["score"], result["total"]), (11, 12))
        review = result["review"]
        self.assertEqual([row["text"] for row in review], [q["text"] for q in started["questions"]])
        self.assertEqual([row["options"][row["correct"]] for row in review], [right[row["text"]] for row in review])
        self.assertEqual(sum(row["chosen"] == row["correct"] for row in review), 11)
        quiz.refresh_from_db()
        self.assertEqual(quiz.questions, questions)

    def test_admin_tries_a_draft_quiz_graded_but_never_saved(self):
        quiz = self.quiz(is_published=False, jumbled=True)
        url = reverse("apex-admin-quiz-try", args=[quiz.id])
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post(url).status_code, 403)
        self.client.force_authenticate(self.admin)
        started = self.client.post(url).data
        self.assertNotIn("correct", str(started["questions"]))
        right = {q["text"]: q["options"][q["correct"]] for q in QUESTIONS}
        answers = {str(i): q["options"].index(right[q["text"]]) for i, q in enumerate(started["questions"])}
        result = self.client.post(url, {"token": started["token"], "answers": answers}, format="json").data
        self.assertEqual((result["score"], result["total"]), (2, 2))
        self.assertEqual([row["chosen"] for row in result["review"]], [row["correct"] for row in result["review"]])
        bad = self.client.post(url, {"token": started["token"] + "x", "answers": answers}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertFalse(ApexQuizAttempt.objects.exists())

    def test_late_answers_are_ignored_and_saved_ones_graded(self):
        self.register()
        quiz = self.quiz()
        self.client.force_authenticate(self.user)
        url = reverse("apex-attempt", args=[self.start(quiz).data["id"]])
        self.client.put(url, {"answers": {"0": 1}}, format="json")
        ApexQuizAttempt.objects.update(deadline=timezone.now() - timedelta(minutes=1))
        result = self.client.post(url, {"answers": {"0": 1, "1": 3}}, format="json").data
        self.assertEqual(result["score"], 1)

    def test_admin_edit_does_not_change_running_attempt(self):
        self.register()
        quiz = self.quiz()
        self.client.force_authenticate(self.user)
        url = reverse("apex-attempt", args=[self.start(quiz).data["id"]])
        quiz.questions = [QUESTIONS[1]]
        quiz.save()
        result = self.client.post(url, {"answers": {"0": 1, "1": 3}}, format="json").data
        self.assertEqual((result["score"], result["total"]), (2, 2))

    def test_quiz_access_rules(self):
        quiz = self.quiz()
        old = self.quiz(date=self.today - timedelta(days=1))
        self.client.force_authenticate(self.user)
        self.assertEqual(self.start(quiz).status_code, 403)
        self.register()
        # A quiz someone missed stays open on the days after it.
        self.assertEqual(self.start(old).status_code, 200)
        attempt_id = self.start(quiz).data["id"]
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(reverse("apex-attempt", args=[attempt_id])).status_code, 404)

    # Activities

    def test_uploaded_file_round_trips_through_signed_link(self):
        content = b"%PDF" + b"x" * (ApexActivityChunk.SIZE * 2)
        self.client.force_authenticate(self.admin)
        data = {"title": "Notes", "date": self.today, "kind": "pdf"}
        response = self.client.post(
            reverse("apex-admin-activities"), {**data, "file": SimpleUploadedFile("notes.pdf", content)}
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ApexActivityChunk.objects.count(), 3)

        self.register()
        self.client.force_authenticate(self.user)
        url = self.client.get(reverse("apex-portal")).data["days"][0]["activities"][0]["url"]
        self.client.force_authenticate(None)
        download = self.client.get(url)
        self.assertEqual(b"".join(download.streaming_content), content)
        self.assertEqual(download["Content-Type"], "application/pdf")
        self.assertEqual(self.client.get(url.split("?")[0]).status_code, 403)

    def test_activity_validation(self):
        self.client.force_authenticate(self.admin)
        url = reverse("apex-admin-activities")
        data = {"title": "Notes", "date": self.today, "kind": "pdf"}
        self.assertEqual(self.client.post(url, data).status_code, 400)
        self.assertEqual(
            self.client.post(url, {**data, "file": SimpleUploadedFile("evil.html", b"x")}).status_code, 400
        )
        self.assertEqual(self.client.post(url, {**data, "link": "javascript:alert(1)"}).status_code, 400)
        self.assertEqual(self.client.post(url, {**data, "link": "https://example.com/a"}).status_code, 201)

    # Admin

    def test_admin_endpoints_are_admin_only(self):
        self.client.force_authenticate(self.user)
        for name in ("apex-admin-registrations", "apex-admin-quizzes", "apex-admin-activities"):
            self.assertEqual(self.client.get(reverse(name)).status_code, 403)
        self.assertEqual(self.client.patch(reverse("apex-admin-program"), {"title": "x"}).status_code, 403)

    def test_admin_quiz_lifecycle(self):
        self.client.force_authenticate(self.admin)
        url = reverse("apex-admin-quizzes")
        data = {"title": "Quiz", "date": str(self.today), "is_published": True, "jumbled": False}
        self.assertEqual(self.client.post(url, {**data, "questions": []}, format="json").status_code, 400)
        bad = [{"text": "Q", "options": ["a", ""], "correct": 0}]
        self.assertEqual(self.client.post(url, {**data, "questions": bad}, format="json").status_code, 400)
        created = self.client.post(url, {**data, "questions": QUESTIONS}, format="json")
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.data["duration_minutes"], 10)

        self.register()
        quiz = ApexQuiz.objects.get()
        self.client.force_authenticate(self.user)
        attempt_url = reverse("apex-attempt", args=[self.start(quiz).data["id"]])
        self.client.post(attempt_url, {"answers": {"0": 1}}, format="json")

        self.client.force_authenticate(self.admin)
        rows = self.client.get(reverse("apex-admin-results", args=[quiz.id])).data
        self.assertEqual((rows[0]["full_name"], rows[0]["score"]), ("Asha Rao", 1))
        self.client.delete(reverse("apex-admin-attempt", args=[rows[0]["id"]]))
        self.client.force_authenticate(self.user)
        self.assertFalse(self.start(quiz).data["submitted"])

    def test_program_dates_must_be_in_order(self):
        self.client.force_authenticate(self.admin)
        url = reverse("apex-admin-program")
        for end_date, expected in (("2027-01-01", 400), ("2027-01-09", 200)):
            response = self.client.patch(url, {"start_date": "2027-01-05", "end_date": end_date}, format="json")
            self.assertEqual(response.status_code, expected)
