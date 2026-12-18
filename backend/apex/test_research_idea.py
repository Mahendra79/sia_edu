import io
import zipfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from apex.models import ApexRegistration, ApexResearchIdea

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def docx(name="idea.docx", folder="word/"):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr(f"{folder}document.xml", "<w:document/>")
    return SimpleUploadedFile(name, buffer.getvalue())


class ResearchIdeaTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user("asha", "asha@example.com", "Pass123!x", name="Asha", phone="9000000001")
        ApexRegistration.objects.create(user=self.user, full_name="Asha Rao", organization="KSV", designation="Professor")
        self.admin = User.objects.create_user(
            "boss", "boss@example.com", "Pass123!x", name="Boss", phone="9000000002", is_staff=True
        )
        self.url = reverse("apex-research-idea")
        self.data = {"title": "Quantum error correction", "researcher_type": "faculty", "abstract": "An idea."}

    def send(self, **changes):
        return self.client.post(self.url, {**self.data, **changes}, format="multipart")

    def test_participant_submits_edits_and_sees_it_in_the_portal(self):
        self.client.force_authenticate(self.user)
        self.assertIsNone(self.client.get(self.url).data["idea"])
        self.assertFalse(self.client.get(reverse("apex-portal")).data["research_idea_submitted"])
        created = self.send(file=SimpleUploadedFile("idea.pdf", PDF)).data["idea"]
        self.assertEqual((created["title"], created["file_name"]), ("Quantum error correction", "idea.pdf"))
        self.assertTrue(self.client.get(reverse("apex-portal")).data["research_idea_submitted"])
        # Saving again changes the same idea; without a new file the document stays.
        changed = self.send(title="Better title", researcher_type="student").data["idea"]
        self.assertEqual((changed["title"], changed["researcher_type"], changed["file_name"]), ("Better title", "student", "idea.pdf"))
        self.assertEqual(ApexResearchIdea.objects.count(), 1)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(changed["file_url"]).content, PDF)
        self.client.force_authenticate(self.user)
        removed = self.send(remove_file="true").data["idea"]
        self.assertEqual((removed["file_name"], removed["file_url"]), ("", ""))

    def test_fields_and_document_are_checked(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.send(title="").status_code, 400)
        self.assertEqual(self.send(researcher_type="other").status_code, 400)
        self.assertEqual(self.send(abstract="x" * 5001).status_code, 400)
        self.assertEqual(self.send(abstract="x" * 5000).status_code, 200)
        self.assertEqual(self.send(abstract="x\r\n" * 1666).status_code, 200)
        self.assertIn("PDF or DOCX", self.send(file=SimpleUploadedFile("idea.pptx", PDF)).data["detail"])
        self.assertIn("not a real", self.send(file=SimpleUploadedFile("idea.pdf", b"hello")).data["detail"])
        self.assertIn("not a real", self.send(file=docx(folder="ppt/")).data["detail"])
        big = SimpleUploadedFile("idea.pdf", PDF + b"0" * (1024 * 1024))
        self.assertIn("1 MB or smaller", self.send(file=big).data["detail"])
        self.assertEqual(self.send(file=docx()).status_code, 200)

    def test_admin_lists_and_deletes_ideas(self):
        self.client.force_authenticate(self.user)
        self.send(file=docx())
        self.client.force_authenticate(self.admin)
        rows = self.client.get(reverse("apex-admin-research-ideas")).data
        self.assertEqual((rows[0]["name"], rows[0]["researcher_type_label"]), ("Asha Rao", "Faculty researcher"))
        self.assertTrue(rows[0]["file_url"])
        self.client.delete(reverse("apex-admin-research-idea", args=[rows[0]["id"]]))
        self.assertFalse(ApexResearchIdea.objects.exists())

    def test_people_who_are_not_registered_cannot_submit(self):
        stranger = User.objects.create_user("x", "x@example.com", "Pass123!x", name="X", phone="9000000003")
        self.client.force_authenticate(stranger)
        self.assertEqual(self.send().status_code, 403)
