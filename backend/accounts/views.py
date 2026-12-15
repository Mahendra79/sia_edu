import logging

from django.conf import settings
from django.db import IntegrityError
from django.db.models import Q
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from accounts.models import EmailVerificationToken, PasswordResetToken, User
from accounts.email_service import (
    send_password_reset_verification_code_email,
    send_registration_success_email,
    send_verification_code_email,
)
from accounts.permissions import IsActiveAuthenticated, IsAdminUserRole
from accounts.serializers import (
    AdminUserUpdateSerializer,
    CustomTokenObtainPairSerializer,
    LogoutSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ResendVerificationSerializer,
    SignupSerializer,
    UserSerializer,
    VerifyEmailSerializer,
    needs_email_verification,
)
from accounts.throttles import LoginAccountThrottle
from analytics.models import AdminActivityLog
from deleted_records.services import record_soft_delete
from payments.models import PaymentTransaction
from payments.serializers import PaymentTransactionSerializer

logger = logging.getLogger(__name__)

VERIFICATION_OFF = "You do not need to verify your email right now."
PASSWORD_RESET_OFF = (
    "Password reset by email is not available right now. Please write to info@siasoftwareinnovations.com for help."
)


def _log_admin_action(user, action: str, target_type: str, target_id: str, details: str = ""):
    if user and user.is_authenticated and user.is_admin:
        AdminActivityLog.objects.create(
            admin_user=user,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details,
        )


def _send_email_verification_token(user: User) -> EmailVerificationToken | None:
    if not settings.EMAIL_ENABLED:
        return None
    token = EmailVerificationToken.issue_for_user(user)
    try:
        send_verification_code_email(user=user, verification_code=token.otp_code)
    except Exception:
        logger.exception("Failed to send verification email for user_id=%s", user.id)
    return token


def _issue_auth_payload(user: User, message: str) -> dict:
    refresh = RefreshToken.for_user(user)
    return {
        "message": message,
        "user": UserSerializer(user).data,
        "access": str(refresh.access_token),
        "refresh": str(refresh),
    }


def _attach_verification_meta(payload: dict, user: User, token: EmailVerificationToken | None = None) -> dict:
    payload["requires_email_verification"] = needs_email_verification(user)
    payload["verification_email"] = user.email
    if token and settings.AUTH_DEBUG_TOKENS:
        payload["debug_verification"] = {"otp_code": token.otp_code}
    return payload


class SignupView(generics.CreateAPIView):
    serializer_class = SignupSerializer
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def create(self, request, *args, **kwargs):
        try:
            username = request.data.get("username", "").strip()
            email = request.data.get("email", "").strip()
            phone = request.data.get("phone", "").strip()
            password = request.data.get("password", "")

            existing_user = User.objects.filter(
                Q(username__iexact=username) | Q(email__iexact=email) | Q(phone=phone)
            ).first()
            if existing_user:
                if existing_user.is_deleted or not existing_user.is_active:
                    return Response(
                        {"detail": "Unable to create account right now. Please try again later or contact support."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                field = None
                if username and existing_user.username.lower() == username.lower():
                    field = "username"
                    detail = "Username is unavailable. Please choose a different one."
                elif email and existing_user.email.lower() == email.lower():
                    field = "email"
                    detail = "This email is already registered."
                elif phone and existing_user.phone == phone:
                    field = "phone"
                    detail = "Phone number is already registered."
                else:
                    detail = "Signup failed due to invalid inputs. Please review and try again."
                return Response({"detail": detail, "field": field}, status=status.HTTP_400_BAD_REQUEST)

            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            user = serializer.save()
            token = _send_email_verification_token(user)

            return Response(
                _attach_verification_meta(
                    _issue_auth_payload(user, "Welcome to SIA! Your account has been created successfully. You're now logged in."),
                    user,
                    token,
                ),
                status=status.HTTP_201_CREATED,
            )
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        except IntegrityError:
            logger.exception("Signup failed due to integrity constraint.")
            return Response(
                {"detail": "Unable to create account right now. Please try again later or contact support."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            logger.exception("Unexpected signup failure.")
            detail = (
                str(exc)
                if settings.DEBUG
                else "Unable to create account right now. Please try again later or contact support."
            )
            return Response({"detail": detail}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class SignupAvailabilityView(APIView):
    """Tells the signup form whether a username, email or phone is free, while it is typed.

    A POST, so that emails and phone numbers stay out of the server's address logs.
    """

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "signup_check"

    def post(self, request):
        serializer = SignupSerializer()
        checks = {
            "username": serializer.validate_username,
            "email": serializer.validate_email,
            "phone": serializer.validate_phone,
        }
        check = checks.get(str(request.data.get("field")))
        if not check:
            return Response({"detail": "Unknown field."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            check(str(request.data.get("value") or ""))
        except DRFValidationError as exc:
            return Response({"available": False, "detail": str(exc.detail[0])})
        return Response({"available": True})


class LoginView(TokenObtainPairView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle, LoginAccountThrottle]
    throttle_scope = "login"
    serializer_class = CustomTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        username = request.data.get("username", "")
        try:
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            response_data = serializer.validated_data

            if isinstance(response_data, dict):
                user_payload = response_data.get("user") if isinstance(response_data, dict) else {}
                user_id = user_payload.get("id") if isinstance(user_payload, dict) else None
                token = None
                if user_id:
                    user = User.objects.filter(id=user_id, is_deleted=False).first()
                    if user:
                        response_data = _attach_verification_meta(response_data, user, token)
            if settings.DEBUG:
                logger.warning("Login attempt received for '%s' with status %s", username, status.HTTP_200_OK)
            return Response(response_data, status=status.HTTP_200_OK)
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_401_UNAUTHORIZED)
        except Exception as exc:
            logger.exception("Unexpected login failure for '%s'.", username)
            detail = str(exc) if settings.DEBUG else "Login failed on server."
            return Response({"detail": detail}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class RefreshTokenView(TokenRefreshView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        OutstandingToken.objects.filter(expires_at__lt=timezone.now()).delete()
        return super().post(request, *args, **kwargs)


class LogoutView(APIView):
    permission_classes = [IsActiveAuthenticated]

    def post(self, request):
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            token = RefreshToken(serializer.validated_data["refresh"])
            token.blacklist()
        except Exception:
            return Response({"detail": "Invalid refresh token."}, status=status.HTTP_400_BAD_REQUEST)

        return Response({"message": "Logged out successfully."}, status=status.HTTP_200_OK)


class ProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer
    permission_classes = [IsActiveAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "profile"

    def get_object(self):
        return self.request.user

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        previous_email = instance.email
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        try:
            user = serializer.save()
        except IntegrityError:
            logger.exception("Profile update failed due to integrity constraint for user_id=%s", instance.id)
            return Response(
                {"detail": "That email, username, or phone number is already in use. Please choose a different one."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if user.email.lower() != previous_email.lower():
            user.is_email_verified = False
            user.save(update_fields=["is_email_verified", "updated_at"])
            _send_email_verification_token(user)

        return Response(self.get_serializer(user).data, status=status.HTTP_200_OK)


class VerifyEmailView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        verification = (
            EmailVerificationToken.objects.select_related("user")
            .filter(
                user__email__iexact=serializer.validated_data["email"],
                otp_code=serializer.validated_data["otp_code"],
            )
            .first()
        )
        if not verification or not verification.is_valid():
            return Response({"detail": "Verification code is invalid or expired."}, status=status.HTTP_400_BAD_REQUEST)

        user = verification.user
        user.is_email_verified = True
        user.save(update_fields=["is_email_verified", "updated_at"])

        verification.is_used = True
        verification.save(update_fields=["is_used"])
        try:
            if settings.EMAIL_ENABLED:
                send_registration_success_email(user=user)
        except Exception:
            logger.exception("Failed to send registration success email for user_id=%s", user.id)
        return Response({"message": "Email verified successfully."}, status=status.HTTP_200_OK)


class ResendVerificationView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        if not settings.EMAIL_ENABLED:
            return Response({"detail": VERIFICATION_OFF}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        serializer = ResendVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = User.objects.filter(email__iexact=serializer.validated_data["email"], is_deleted=False).first()
        if not user:
            return Response({"message": "If the account exists, a verification email was sent."})

        token = _send_email_verification_token(user)
        response_payload = {"message": "Verification email sent."}
        if settings.AUTH_DEBUG_TOKENS:
            response_payload["debug_verification"] = {"otp_code": token.otp_code}
        return Response(response_payload, status=status.HTTP_200_OK)


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        if not settings.EMAIL_ENABLED:
            return Response({"detail": PASSWORD_RESET_OFF}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"], is_deleted=False).first()

        if user:
            reset_token = PasswordResetToken.issue_for_user(user)
            try:
                send_password_reset_verification_code_email(user=user, verification_code=reset_token.otp_code)
            except Exception:
                logger.exception("Failed to send password reset email for user_id=%s", user.id)
                return Response(
                    {"detail": "Unable to send reset email right now. Please try again later."},
                    status=status.HTTP_502_BAD_GATEWAY,
                )
            response_payload = {"message": "Verification code is sent."}
            if settings.AUTH_DEBUG_TOKENS:
                response_payload["debug_reset"] = {"otp_code": reset_token.otp_code}
            return Response(response_payload)
        return Response({"detail": "This email is not registered."}, status=status.HTTP_400_BAD_REQUEST)


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        reset_token = (
            PasswordResetToken.objects.select_related("user")
            .filter(
                user__email__iexact=serializer.validated_data["email"],
                otp_code=serializer.validated_data["otp_code"],
            )
            .first()
        )
        if not reset_token or not reset_token.is_valid():
            return Response(
                {"detail": "OTP is invalid or expired. Please request a new one."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = reset_token.user
        user.set_password(serializer.validated_data["password"])
        user.save(update_fields=["password", "updated_at"])

        reset_token.is_used = True
        reset_token.save(update_fields=["is_used"])
        return Response({"message": "Password reset successful."}, status=status.HTTP_200_OK)


class AdminUsersView(generics.ListAPIView):
    serializer_class = UserSerializer
    permission_classes = [IsAdminUserRole]

    def get_queryset(self):
        scope = self.request.query_params.get("scope", "all").strip().lower()
        payment_status = self.request.query_params.get("payment_status", "").strip().lower()
        queryset = User.objects.filter(is_deleted=False).select_related("apex_registration")

        if scope == "verified":
            queryset = queryset.filter(is_email_verified=True)
        elif scope == "unverified":
            queryset = queryset.filter(is_email_verified=False)
        elif scope == "active":
            queryset = queryset.filter(is_active=True)
        elif scope == "inactive":
            queryset = queryset.filter(is_active=False)
        elif scope == "payment_users":
            queryset = queryset.filter(payment_transactions__is_deleted=False)
        elif scope == "non_payment_users":
            queryset = queryset.exclude(payment_transactions__is_deleted=False)

        if payment_status in {"success", "failed", "pending"}:
            queryset = queryset.filter(
                payment_transactions__is_deleted=False,
                payment_transactions__payment_status=payment_status,
            )

        _log_admin_action(self.request.user, "view_users", "User", "list")
        return queryset.distinct().order_by("-created_at")


class AdminUserDetailView(generics.RetrieveUpdateAPIView):
    permission_classes = [IsAdminUserRole]
    serializer_class = AdminUserUpdateSerializer
    queryset = User.objects.filter(is_deleted=False)
    lookup_url_kwarg = "user_id"

    def get(self, request, *args, **kwargs):
        user = self.get_object()
        return Response(UserSerializer(user).data, status=status.HTTP_200_OK)

    def patch(self, request, *args, **kwargs):
        user = self.get_object()
        previous_email = user.email
        serializer = self.get_serializer(user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            serializer.save()
        except IntegrityError:
            logger.exception("Admin user update failed due to integrity constraint for user_id=%s", user.id)
            return Response(
                {"detail": "That email, username, or phone number is already in use. Please choose a different one."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # If the admin changed the email without explicitly setting the verification
        # flag in the same request, the new address hasn't actually been confirmed.
        if (
            "email" in request.data
            and user.email.lower() != previous_email.lower()
            and "is_email_verified" not in request.data
        ):
            user.is_email_verified = False
            user.save(update_fields=["is_email_verified", "updated_at"])

        _log_admin_action(request.user, "update_user", "User", str(user.id), user.email)
        return Response(UserSerializer(user).data, status=status.HTTP_200_OK)


class AdminUserSoftDeleteView(APIView):
    permission_classes = [IsAdminUserRole]

    def patch(self, request, user_id: int):
        user = User.objects.filter(id=user_id, is_deleted=False).first()
        if not user:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)

        reason = request.data.get("reason", "admin_soft_delete")
        record_soft_delete(user, deleted_by=request.user, reason=reason)
        user.soft_delete()
        _log_admin_action(request.user, "delete_user", "User", str(user.id), user.email)
        return Response({"message": "User soft deleted."}, status=status.HTTP_200_OK)


class AdminUserPaymentHistoryView(generics.ListAPIView):
    serializer_class = PaymentTransactionSerializer
    permission_classes = [IsAdminUserRole]

    def get_queryset(self):
        _log_admin_action(self.request.user, "view_user_payments", "User", str(self.kwargs["user_id"]))
        return (
            PaymentTransaction.objects.select_related("user", "course")
            .filter(user_id=self.kwargs["user_id"], is_deleted=False)
            .order_by("-created_at")
        )

