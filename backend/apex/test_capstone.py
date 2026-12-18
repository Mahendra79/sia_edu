import io
import zipfile
from datetime import timedelta
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexCapstone, ApexCapstoneChunk, ApexCapstoneFile, ApexRegistration, ApexTeam


def office_file(name, folder, size=0):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr(f"{folder}document.xml", "x" * size)
    return SimpleUploadedFile(name, buffer.getvalue())


def zip_file(name="code.zip", size=10):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as archive:
        archive.writestr("main.py", "x" * size)
    return SimpleUploadedFile(name, buffer.getvalue())


class CapstoneTests(APITestCase):
    def setUp(self):
        self.team = ApexTeam.objects.create(name="Qubits")
        self.other_team = ApexTeam.objects.create(name="Photons")
        self.leader = self.person("lead", team=self.team, is_leader=True)
        self.member = self.person("mem", team=self.team)
        self.outsider = self.person("out", team=self.other_team, is_leader=True)
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000099", is_staff=True
        )
        self.capstone = ApexCapstone.load()
        self.capstone.is_open = True
        self.capstone.save()

    def person(self, name, **details):
        user = User.objects.create_user(name, f"{name}@example.com", "Pass123!x", name=name, phone=f"9{abs(hash(name)) % 10**9:09d}")
        ApexRegistration.objects.create(
            user=user, full_name=name.title(), organization="KSV", designation="Professor", **details
        )
        return user

    def as_user(self, user):
        self.client.force_authenticate(user)

    def upload(self, kind, upload):
        return self.client.post(reverse("apex-capstone-upload", args=[kind]), {"file": upload}, format="multipart")

    def submit(self):
        return self.client.post(reverse("apex-capstone"))

    def test_closed_capstone_is_hidden_from_teams_but_not_admins(self):
        self.capstone.is_open = False
        self.capstone.save()
        self.as_user(self.leader)
        self.assertEqual(self.client.get(reverse("apex-capstone")).status_code, 404)
        self.assertIsNone(self.client.get(reverse("apex-portal")).data["capstone"])
        self.as_user(self.admin)
        self.assertEqual(self.client.get(reverse("apex-capstone")).status_code, 200)

    def test_admin_in_a_test_team_can_try_it_while_closed(self):
        self.capstone.is_open = False
        self.capstone.save()
        test_team = ApexTeam.objects.create(name="Test team")
        ApexRegistration.objects.create(
            user=self.admin, full_name="Boss", organization="KSV", designation="Admin", team=test_team, is_leader=True
        )
        self.as_user(self.admin)
        self.client.patch(reverse("apex-capstone"), {"title": "Trial"}, format="json")
        self.assertEqual(self.upload("zip", zip_file()).status_code, 200)
        self.assertEqual(self.submit().data["submission"]["status"], "submitted")
        # Real teams still cannot see or use it.
        self.as_user(self.leader)
        self.assertEqual(self.upload("zip", zip_file()).status_code, 404)

    def test_leader_uploads_and_submits_and_it_is_final(self):
        self.as_user(self.leader)
        self.assertEqual(self.submit().status_code, 400)  # no title, no files
        self.client.patch(reverse("apex-capstone"), {"title": "Grover search"}, format="json")
        self.assertIn("at least one file", self.submit().data["detail"])
        response = self.upload("ppt", office_file("slides.pptx", "ppt/"))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["submission"]["status"], "draft")
        submitted = self.submit().data
        self.assertEqual(submitted["submission"]["status"], "submitted")
        self.assertFalse(submitted["accepting"])
        # Final: no more changes without the admin.
        self.assertEqual(self.upload("doc", office_file("report.docx", "word/")).status_code, 400)
        self.assertEqual(
            self.client.patch(reverse("apex-capstone"), {"title": "New"}, format="json").status_code, 400
        )
        self.assertEqual(self.client.get(reverse("apex-portal")).data["capstone"]["status"], "submitted")

    def test_admin_allows_one_team_to_reupload_once(self):
        self.as_user(self.leader)
        self.client.patch(reverse("apex-capstone"), {"title": "Grover"}, format="json")
        self.upload("zip", zip_file())
        self.submit()
        self.as_user(self.admin)
        self.client.patch(reverse("apex-admin-capstone-team", args=[self.team.id]), {"unlocked": True}, format="json")
        self.as_user(self.leader)
        replaced = self.upload("zip", zip_file("code2.zip"))
        self.assertEqual(replaced.status_code, 200, replaced.data)
        self.assertEqual(replaced.data["submission"]["status"], "draft")
        self.assertEqual(ApexCapstoneFile.objects.count(), 1)
        self.assertEqual(self.submit().data["submission"]["status"], "submitted")
        # The re-upload was used up by submitting again.
        self.assertEqual(self.upload("zip", zip_file()).status_code, 400)

    def test_only_leader_or_allowed_member_can_change_it(self):
        self.as_user(self.leader)
        self.upload("doc", office_file("report.docx", "word/"))
        self.assertTrue(self.client.get(reverse("apex-capstone")).data["submission"]["files"][0]["url"])
        self.as_user(self.member)
        self.assertEqual(self.upload("zip", zip_file()).status_code, 403)
        seen = self.client.get(reverse("apex-capstone")).data
        self.assertFalse(seen["can_edit"])
        # A plain member sees the file but gets no download link.
        self.assertEqual([(f["file_name"], f["url"]) for f in seen["submission"]["files"]], [("report.docx", "")])
        self.as_user(self.admin)
        member = ApexRegistration.objects.get(user=self.member)
        self.client.patch(
            reverse("apex-admin-capstone-person", args=[member.id]), {"can_submit_capstone": True}, format="json"
        )
        self.as_user(self.member)
        self.assertEqual(self.upload("zip", zip_file()).status_code, 200)
        self.assertTrue(all(f["url"] for f in self.client.get(reverse("apex-capstone")).data["submission"]["files"]))
        # Another team never sees this team's work.
        self.as_user(self.outsider)
        self.assertEqual(self.client.get(reverse("apex-capstone")).data["submission"]["files"], [])

    def test_files_must_be_real_and_fit_the_team_limit(self):
        self.as_user(self.leader)
        fake = SimpleUploadedFile("slides.pptx", b"not really a presentation")
        self.assertIn("not a real", self.upload("ppt", fake).data["detail"])
        docx_as_pptx = office_file("slides.pptx", "word/")
        self.assertIn("not a real", self.upload("ppt", docx_as_pptx).data["detail"])
        self.assertIn("Choose a", self.upload("doc", zip_file("report.zip")).data["detail"])
        self.capstone.max_total_mb = 1
        self.capstone.save()
        self.assertEqual(self.upload("zip", zip_file(size=700 * 1024)).status_code, 200)
        too_much = self.upload("ppt", office_file("slides.pptx", "ppt/", size=400 * 1024))
        self.assertIn("at most 1 MB", too_much.data["detail"])
        # Replacing a file only counts the new one.
        self.assertEqual(self.upload("zip", zip_file(size=900 * 1024)).status_code, 200)

    def test_storage_for_all_teams_is_capped(self):
        self.as_user(self.leader)
        with mock.patch.object(ApexCapstone, "STORAGE_LIMIT_BYTES", 1024):
            self.assertIn("space for capstone files is full", self.upload("zip", zip_file(size=4096)).data["detail"])

    def test_deadline_locks_unsubmitted_work(self):
        self.capstone.deadline = timezone.now() - timedelta(minutes=1)
        self.capstone.save()
        self.as_user(self.leader)
        self.assertIn("deadline has passed", self.upload("zip", zip_file()).data["detail"])

    def test_files_download_with_their_token_and_are_removed_with_replacement(self):
        self.as_user(self.leader)
        upload = zip_file(size=1500 * 1024)
        content = upload.read()
        upload.seek(0)
        file_card = self.upload("zip", upload).data["submission"]["files"][0]
        self.assertGreater(ApexCapstoneChunk.objects.count(), 1)
        self.client.force_authenticate(None)
        downloaded = self.client.get(file_card["url"])
        self.assertEqual(b"".join(downloaded.streaming_content), content)
        self.assertEqual(self.client.get(file_card["url"] + "x").status_code, 403)
        self.as_user(self.leader)
        self.client.delete(reverse("apex-capstone-upload", args=["zip"]))
        self.assertFalse(ApexCapstoneChunk.objects.exists())

    def test_admin_sees_every_team_and_changes_the_limit(self):
        self.as_user(self.admin)
        data = self.client.get(reverse("apex-admin-capstone")).data
        self.assertEqual([team["name"] for team in data["teams"]], ["Photons", "Qubits"])
        self.assertIn("database_bytes", data["storage"])
        changed = self.client.patch(reverse("apex-admin-capstone"), {"max_total_mb": 40}, format="json")
        self.assertEqual(changed.data["max_total_mb"], 40)
        too_big = self.client.patch(reverse("apex-admin-capstone"), {"max_total_mb": 1000}, format="json")
        self.assertEqual(too_big.status_code, 400)
