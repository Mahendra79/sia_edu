from unittest.mock import patch

from django.core import mail
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import EmailVerificationToken, User


@override_settings(EMAIL_ENABLED=False)
class EmailTurnedOffTests(APITestCase):
    """With email off, accounts work as usual and nothing is sent."""

    @patch("accounts.email_service.requests.post")
    def test_accounts_work_without_any_email(self, send):
        details = {
            "name": "Asha Rao",
            "username": "asha",
            "email": "asha@example.com",
            "phone": "9000000001",
            "password": "StrongPass123!",
            "confirm_password": "StrongPass123!",
        }
        signup = self.client.post(reverse("signup"), details, format="json")
        self.assertEqual(signup.status_code, status.HTTP_201_CREATED)
        self.assertFalse(signup.data["requires_email_verification"])
        self.assertFalse(User.objects.get().is_email_verified)

        login = self.client.post(
            reverse("login"), {"username": "asha", "password": "StrongPass123!"}, format="json"
        )
        self.assertEqual(login.status_code, status.HTTP_200_OK)
        self.assertFalse(login.data["user"]["needs_email_verification"])

        for name in ("password-reset-request", "resend-verification"):
            response = self.client.post(reverse(name), {"email": "asha@example.com"}, format="json")
            self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
            self.assertIn("right now", response.data["detail"])
        send.assert_not_called()


class SignupAvailabilityTests(APITestCase):
    def check(self, field, value):
        return self.client.post(reverse("signup-check"), {"field": field, "value": value}, format="json")

    def test_used_details_are_reported_whatever_their_case(self):
        User.objects.create_user("asha", "asha@example.com", "StrongPass123!", name="Asha", phone="9000000001")
        for field, used in (("username", "ASHA "), ("email", "Asha@Example.com"), ("phone", "9000000001")):
            data = self.check(field, used).data
            self.assertFalse(data["available"])
            self.assertTrue(data["detail"])
        for field, free in (("username", "asha2"), ("email", "asha2@example.com"), ("phone", "9000000002")):
            self.assertEqual(self.check(field, free).data, {"available": True})
        self.assertFalse(self.check("username", "bad name!").data["available"])
        self.assertEqual(self.check("password", "x").status_code, 400)

    def test_signup_names_the_field_that_is_already_used(self):
        User.objects.create_user("asha", "asha@example.com", "StrongPass123!", name="Asha", phone="9000000001")
        other = {"username": "ravi", "email": "ravi@example.com", "phone": "9000000002"}
        for field, used in (("username", "asha"), ("email", "asha@example.com"), ("phone", "9000000001")):
            response = self.client.post(reverse("signup"), {**other, field: used}, format="json")
            self.assertEqual((response.status_code, response.data["field"]), (400, field))


@override_settings(
    EMAIL_ENABLED=True, BREVO_API_KEY="", EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"
)
class AuthVerificationFlowTests(APITestCase):
    def setUp(self):
        self.signup_url = reverse("signup")
        self.login_url = reverse("login")
        self.verify_email_url = reverse("verify-email")
        self.resend_verification_url = reverse("resend-verification")
        self.password_reset_request_url = reverse("password-reset-request")

    def _create_user(
        self,
        username: str,
        email: str,
        phone: str,
        password: str = "StrongPass123!",
        is_email_verified: bool = False,
    ):
        return User.objects.create_user(
            username=username,
            email=email,
            phone=phone,
            name="Test User",
            password=password,
            is_email_verified=is_email_verified,
        )

    def test_login_allows_unverified_email(self):
        user = self._create_user("unverified", "unverified@example.com", "1000000000", is_email_verified=False)

        response = self.client.post(
            self.login_url,
            {"username": user.username, "password": "StrongPass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertEqual(response.data["user"]["id"], user.id)

    def test_login_allows_verified_email(self):
        user = self._create_user("verified", "verified@example.com", "1000000001", is_email_verified=True)

        response = self.client.post(
            self.login_url,
            {"username": user.email, "password": "StrongPass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertEqual(response.data["user"]["id"], user.id)

    def test_signup_issues_tokens_for_new_user(self):
        response = self.client.post(
            self.signup_url,
            {
                "name": "Signup User",
                "username": "signup_user",
                "email": "signup@example.com",
                "phone": "1000000002",
                "password": "StrongPass123!",
                "confirm_password": "StrongPass123!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertEqual(response.data["user"]["email"], "signup@example.com")

        user = User.objects.get(email="signup@example.com")
        self.assertFalse(user.is_email_verified)
        self.assertEqual(EmailVerificationToken.objects.filter(user=user, is_used=False).count(), 1)
        self.assertTrue(response.data["requires_email_verification"])
        self.assertEqual(response.data["verification_email"], "signup@example.com")
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("verification code", mail.outbox[0].subject.lower())
        self.assertEqual(len(mail.outbox[0].alternatives), 1)
        self.assertIn("text/html", mail.outbox[0].alternatives[0][1])
        self.assertIn("Verification Code", mail.outbox[0].alternatives[0][0])
        self.assertNotIn("Use OTP", mail.outbox[0].alternatives[0][0])

    def test_signup_existing_user_with_matching_password_logs_in(self):
        user = self._create_user("existing_user", "existing@example.com", "1000000003", is_email_verified=False)

        response = self.client.post(
            self.signup_url,
            {
                "name": "Existing User",
                "username": "existing_user",
                "email": "existing@example.com",
                "phone": "1000000003",
                "password": "StrongPass123!",
                "confirm_password": "StrongPass123!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertEqual(response.data["user"]["id"], user.id)
        self.assertTrue(response.data["requires_email_verification"])
        self.assertEqual(EmailVerificationToken.objects.filter(user=user, is_used=False).count(), 1)

    def test_login_unverified_user_issues_verification_token(self):
        user = self._create_user("needsverify", "needsverify@example.com", "1000000004", is_email_verified=False)
        self.assertEqual(EmailVerificationToken.objects.filter(user=user).count(), 0)

        response = self.client.post(
            self.login_url,
            {"username": user.username, "password": "StrongPass123!"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["requires_email_verification"])
        self.assertEqual(response.data["verification_email"], user.email)
        self.assertEqual(EmailVerificationToken.objects.filter(user=user, is_used=False).count(), 1)

    def test_resend_verification_issues_token_for_existing_user(self):
        user = self._create_user("resenduser", "resend@example.com", "1000000005", is_email_verified=False)
        response = self.client.post(self.resend_verification_url, {"email": user.email}, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(EmailVerificationToken.objects.filter(user=user, is_used=False).count(), 1)

    def test_verify_email_marks_user_verified(self):
        user = self._create_user("verifyuser", "verify@example.com", "1000000006", is_email_verified=False)
        token = EmailVerificationToken.issue_for_user(user)

        response = self.client.post(
            self.verify_email_url,
            {"email": user.email, "otp_code": token.otp_code},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        token.refresh_from_db()
        self.assertTrue(user.is_email_verified)
        self.assertTrue(token.is_used)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("registration successful", mail.outbox[0].subject.lower())
        self.assertEqual(len(mail.outbox[0].alternatives), 1)
        self.assertIn("Registration Successful", mail.outbox[0].alternatives[0][0])

    def test_password_reset_request_sends_verification_code_html_email(self):
        user = self._create_user("resetuser", "reset@example.com", "1000000007", is_email_verified=True)
        response = self.client.post(
            self.password_reset_request_url,
            {"email": user.email},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("password reset verification code", mail.outbox[0].subject.lower())
        self.assertEqual(len(mail.outbox[0].alternatives), 1)
        self.assertIn("Verification Code", mail.outbox[0].alternatives[0][0])

    def test_signup_rejects_invalid_username_characters(self):
        response = self.client.post(
            self.signup_url,
            {
                "name": "Invalid Username",
                "username": "bad*name",
                "email": "invalid-username@example.com",
                "phone": "1000000999",
                "password": "StrongPass123!",
                "confirm_password": "StrongPass123!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("username", response.data)
        self.assertEqual(
            response.data["username"][0],
            "Username can only contain letters, numbers, and @/./+/-/_ characters.",
        )

    def test_signup_preflight_allows_render_frontend_origin(self):
        response = self.client.options(
            self.signup_url,
            HTTP_ORIGIN="https://siasoftwareinnovationseducation.onrender.com",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.get("Access-Control-Allow-Origin"),
            "https://siasoftwareinnovationseducation.onrender.com",
        )


class ProfileValidationTests(APITestCase):
    def setUp(self):
        self.profile_url = reverse("profile")
        self.user = User.objects.create_user(
            username="primary_user",
            email="primary@example.com",
            phone="1000001000",
            name="Primary User",
            password="StrongPass123!",
            is_email_verified=True,
        )
        self.other_user = User.objects.create_user(
            username="taken_user",
            email="taken@example.com",
            phone="1000001001",
            name="Taken User",
            password="StrongPass123!",
            is_email_verified=True,
        )
        self.client.force_authenticate(user=self.user)

    def test_profile_update_rejects_existing_username(self):
        response = self.client.patch(
            self.profile_url,
            {"username": self.other_user.username},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("username", response.data)
        self.assertEqual(response.data["username"][0], "Username already exists.")

    def test_profile_update_rejects_invalid_username_characters(self):
        response = self.client.patch(
            self.profile_url,
            {"username": "bad*name"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("username", response.data)
        self.assertEqual(
            response.data["username"][0],
            "Username can only contain letters, numbers, and @/./+/-/_ characters.",
        )

