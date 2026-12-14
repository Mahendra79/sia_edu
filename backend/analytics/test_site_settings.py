from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from analytics.models import SiteSettings


class SiteSettingsTests(APITestCase):
    def setUp(self):
        self.url = reverse("site-settings")
        self.user = User.objects.create_user("u", "u@example.com", "Pass123!x", name="U", phone="9000000001")
        self.admin = User.objects.create_user(
            "a", "a@example.com", "Pass123!x", name="A", phone="9000000002", is_staff=True
        )

    def test_chatbot_is_off_by_default_and_refuses_messages(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.client.force_authenticate(self.user)
        self.assertFalse(self.client.get(self.url).data["chatbot_enabled"])
        self.assertEqual(self.client.post(reverse("chatbot-message"), {"message": "hi"}).status_code, 403)

    def test_only_admin_can_switch_the_chatbot(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.patch(self.url, {"chatbot_enabled": True}, format="json").status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(self.url, {"chatbot_enabled": True}, format="json").status_code, 200)
        self.assertTrue(SiteSettings.load().chatbot_enabled)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post(reverse("chatbot-message"), {"message": "hi"}).status_code, 200)
