"""The team capstone project: the leader, or a member the admin allows, uploads up to three
files (ZIP, PPT, DOCX) with a title and description, and submits them before the deadline."""

import os
import zipfile

from django.core.signing import BadSignature, TimestampSigner
from django.db import connection, transaction
from django.db.models import Sum
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminUserRole
from apex.models import (
    ApexCapstone,
    ApexCapstoneChunk,
    ApexCapstoneFile,
    ApexCapstoneSubmission,
    ApexRegistration,
    ApexTeam,
)
from apex.permissions import IsAdminOrMonitor
from apex.views import IsApexParticipant
from courses.views import _log_admin_action

TITLE_MAX = 200
DESCRIPTION_MAX = 5000
FILE_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 12
_file_signer = TimestampSigner(salt="apex-capstone-file")

ZIP_MAGIC = (b"PK\x03\x04", b"PK\x05\x06")
OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
# extension: (file starts with, folder an Office file must have inside, content type)
FILE_RULES = {
    ApexCapstoneFile.KIND_ZIP: {".zip": (ZIP_MAGIC, None, "application/zip")},
    ApexCapstoneFile.KIND_PPT: {
        ".pptx": (
            ZIP_MAGIC,
            "ppt/",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ),
        ".ppt": ((OLE_MAGIC,), None, "application/vnd.ms-powerpoint"),
    },
    ApexCapstoneFile.KIND_DOC: {
        ".docx": (
            ZIP_MAGIC,
            "word/",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        ".doc": ((OLE_MAGIC,), None, "application/msword"),
    },
}
KIND_NAMES = {ApexCapstoneFile.KIND_ZIP: "ZIP", ApexCapstoneFile.KIND_PPT: "PPT", ApexCapstoneFile.KIND_DOC: "DOCX"}


def _mb(size) -> str:
    return f"{size / ApexCapstone.MB:.1f} MB"


def _bad(message):
    return Response({"detail": message}, status=status.HTTP_400_BAD_REQUEST)


def _file_problem(kind, upload):
    """Why this upload is not a real file of its kind, or None when it is."""
    extension = os.path.splitext(upload.name)[1].lower()
    rules = FILE_RULES[kind]
    if extension not in rules:
        return f"Choose a {' or '.join(rules)} file."
    magic, office_folder, _ = rules[extension]
    upload.seek(0)
    head = upload.read(8)
    upload.seek(0)
    if not any(head.startswith(start) for start in magic):
        return f"This is not a real {extension} file. Save it again as {extension} and upload that."
    if office_folder:
        # Reads only the list of names at the end of the file; nothing is unpacked.
        try:
            names = zipfile.ZipFile(upload).namelist()
        except zipfile.BadZipFile:
            names = []
        finally:
            upload.seek(0)
        if not any(name.startswith(office_folder) for name in names):
            return f"This is not a real {extension} file. Save it again as {extension} and upload that."
    return None


def file_url(capstone_file, request) -> str:
    token = _file_signer.sign(str(capstone_file.id))
    return request.build_absolute_uri(f"{reverse('apex-capstone-file', args=[capstone_file.id])}?token={token}")


def _file_card(capstone_file, request, can_download):
    return {
        "id": capstone_file.id,
        "kind": capstone_file.kind,
        "file_name": capstone_file.file_name,
        "file_size": capstone_file.file_size,
        "uploaded_at": capstone_file.uploaded_at,
        "uploaded_by": _person_name(capstone_file.uploaded_by),
        # Members who cannot submit only see the list; without a link there is nothing to download.
        "url": file_url(capstone_file, request) if can_download else "",
    }


def _person_name(user):
    if user is None:
        return ""
    registration = getattr(user, "apex_registration", None)
    return registration.full_name if registration else user.name


def submission_status(submission, capstone) -> str:
    if submission is None or (not submission.title and not submission.files.all()):
        return "not_started"
    if submission.submitted_at is None:
        return "draft"
    if capstone.deadline and submission.submitted_at > capstone.deadline:
        return "late"
    return "submitted"


def _submission_card(submission, capstone, request, can_download=True):
    files = list(submission.files.all()) if submission else []
    return {
        "title": submission.title if submission else "",
        "description": submission.description if submission else "",
        "files": [_file_card(item, request, can_download) for item in files],
        "used_bytes": sum(item.file_size for item in files),
        "status": submission_status(submission, capstone),
        "submitted_at": submission.submitted_at if submission else None,
        "submitted_by": _person_name(submission.submitted_by) if submission else "",
        "unlocked": submission.unlocked if submission else False,
    }


def accepts_changes(capstone, submission, is_admin=False) -> bool:
    """Whether the team can change its capstone now: open, and either the admin allowed a
    re-upload, or it is before the deadline and not submitted yet. An admin in a test team
    can also work on it while it is closed, to try it before teams see it."""
    if not capstone.is_open and not is_admin:
        return False
    if submission is not None and submission.unlocked:
        return True
    return not capstone.is_past_deadline() and (submission is None or submission.submitted_at is None)


def storage_used_bytes() -> int:
    return ApexCapstoneFile.objects.aggregate(total=Sum("file_size"))["total"] or 0


def _capstone_card(capstone):
    return {
        "title": capstone.title,
        "instructions": capstone.instructions,
        "is_open": capstone.is_open,
        "deadline": capstone.deadline,
        "max_total_bytes": capstone.max_total_bytes,
    }


def capstone_summary(registration, is_admin) -> dict | None:
    """The small part shown in the participant page menu; None hides the capstone."""
    capstone = ApexCapstone.current()
    if not capstone.is_open and not is_admin:
        return None
    team_id = registration.team_id if registration else None
    submission = (
        ApexCapstoneSubmission.objects.filter(team_id=team_id).prefetch_related("files").first() if team_id else None
    )
    return {"is_open": capstone.is_open, "status": submission_status(submission, capstone) if team_id else None}


def _submissions():
    return ApexCapstoneSubmission.objects.select_related("submitted_by__apex_registration").prefetch_related(
        "files__uploaded_by__apex_registration"
    )


class CapstoneView(APIView):
    """The capstone of the participant's team: GET to see it, PATCH to change the title and description,
    POST to submit it."""

    permission_classes = [IsApexParticipant]

    @staticmethod
    def _can_edit(registration):
        return bool(registration and registration.team_id and (registration.is_leader or registration.can_submit_capstone))

    def _payload(self, request, capstone, registration, submission):
        team = registration.team if registration and registration.team_id else None
        can_edit = self._can_edit(registration)
        return {
            "capstone": _capstone_card(capstone),
            "team": {"name": team.name} if team else None,
            "can_edit": can_edit,
            "accepting": accepts_changes(capstone, submission, request.user.is_admin),
            "past_deadline": capstone.is_past_deadline(),
            "submission": (
                # The leader, members the admin allows, and admins can download; other members only view.
                _submission_card(submission, capstone, request, can_edit or request.user.is_admin) if team else None
            ),
        }

    def _context(self, request):
        capstone = ApexCapstone.current()
        if not capstone.is_open and not request.user.is_admin:
            return capstone, None, None, Response({"detail": "The capstone is not open yet."}, status=404)
        registration = request.apex_registration
        submission = None
        if registration and registration.team_id:
            submission = _submissions().filter(team_id=registration.team_id).first()
        return capstone, registration, submission, None

    def _editable(self, request):
        """The capstone, registration and locked submission when this person may change it now."""
        capstone, registration, _, refusal = self._context(request)
        if refusal:
            return None, None, None, refusal
        if not self._can_edit(registration):
            return None, None, None, Response(
                {"detail": "Only your team leader, or a member the organizers allow, can change the capstone."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if not capstone.is_open and not request.user.is_admin:
            return None, None, None, _bad("The capstone is not open yet.")
        submission, _ = ApexCapstoneSubmission.objects.get_or_create(team_id=registration.team_id)
        submission = ApexCapstoneSubmission.objects.select_for_update().get(pk=submission.pk)
        if not accepts_changes(capstone, submission, request.user.is_admin):
            if submission.submitted_at is not None:
                message = "Your capstone is already submitted. To change it, ask the organizers to allow a re-upload."
            else:
                message = "The deadline has passed, so the capstone can no longer be changed."
            return None, None, None, _bad(message)
        return capstone, registration, submission, None

    def _fresh(self, request):
        capstone, registration, submission, _ = self._context(request)
        return Response(self._payload(request, capstone, registration, submission))

    def get(self, request):
        capstone, registration, submission, refusal = self._context(request)
        return refusal or Response(self._payload(request, capstone, registration, submission))

    def patch(self, request):
        title = request.data.get("title")
        description = request.data.get("description")
        if title is not None and (not isinstance(title, str) or len(title.strip()) > TITLE_MAX):
            return _bad(f"The title can be at most {TITLE_MAX} characters.")
        if description is not None and (not isinstance(description, str) or len(description) > DESCRIPTION_MAX):
            return _bad(f"The description can be at most {DESCRIPTION_MAX} characters.")
        with transaction.atomic():
            _, _, submission, refusal = self._editable(request)
            if refusal:
                return refusal
            if title is not None:
                submission.title = title.strip()
            if description is not None:
                submission.description = description.strip()
            submission.submitted_at = None
            submission.submitted_by = None
            submission.save()
        return self._fresh(request)

    def post(self, request):
        with transaction.atomic():
            _, _, submission, refusal = self._editable(request)
            if refusal:
                return refusal
            if not submission.title:
                return _bad("Add a title before submitting.")
            if not submission.files.exists():
                return _bad("Upload at least one file (ZIP, PPT or DOCX) before submitting.")
            submission.submitted_at = timezone.now()
            submission.submitted_by = request.user
            # A re-upload the admin allowed is used up by submitting again.
            submission.unlocked = False
            submission.save(update_fields=["submitted_at", "submitted_by", "unlocked", "updated_at"])
        return self._fresh(request)


class CapstoneFileUploadView(CapstoneView):
    """POST uploads or replaces the team's file of one kind, DELETE removes it."""

    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request, kind):
        if kind not in FILE_RULES:
            return _bad("Unknown file type.")
        upload = request.FILES.get("file")
        if not upload:
            return _bad("Choose a file to upload.")
        problem = _file_problem(kind, upload)
        if problem:
            return _bad(problem)
        with transaction.atomic():
            capstone, _, submission, refusal = self._editable(request)
            if refusal:
                return refusal
            others = submission.files.exclude(kind=kind).aggregate(total=Sum("file_size"))["total"] or 0
            if others + upload.size > capstone.max_total_bytes:
                left = max(0, capstone.max_total_bytes - others)
                return _bad(
                    f"All files of a team together can be at most {capstone.max_total_mb} MB. "
                    f"This file is {_mb(upload.size)} and there is {_mb(left)} left. Make it smaller "
                    "(for example compress the pictures in the slides) and upload it again."
                )
            replaced = submission.files.filter(kind=kind).aggregate(total=Sum("file_size"))["total"] or 0
            if storage_used_bytes() - replaced + upload.size > ApexCapstone.STORAGE_LIMIT_BYTES:
                return _bad(
                    "The space for capstone files is full, so this file cannot be uploaded. "
                    "Please tell the organizers."
                )
            # Replacing a file removes the old one first, so its space is freed.
            submission.files.filter(kind=kind).delete()
            stem, extension = os.path.splitext(upload.name)
            capstone_file = ApexCapstoneFile.objects.create(
                submission=submission,
                kind=kind,
                file_name=f"{stem[:200]}{extension.lower()}",
                file_size=upload.size,
                uploaded_by=request.user,
            )
            upload.seek(0)
            index = 0
            while data := upload.read(ApexCapstoneChunk.SIZE):
                ApexCapstoneChunk.objects.create(file=capstone_file, index=index, data=data)
                index += 1
            submission.submitted_at = None
            submission.submitted_by = None
            submission.save(update_fields=["submitted_at", "submitted_by", "updated_at"])
        return self._fresh(request)

    def delete(self, request, kind):
        with transaction.atomic():
            _, _, submission, refusal = self._editable(request)
            if refusal:
                return refusal
            submission.files.filter(kind=kind).delete()
            submission.submitted_at = None
            submission.submitted_by = None
            submission.save(update_fields=["submitted_at", "submitted_by", "updated_at"])
        return self._fresh(request)


class CapstoneFileView(APIView):
    """Streams a capstone file. Opened as a plain link, so access comes from the signed token
    given only to the team's members, admins and monitors."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request, file_id):
        try:
            signed_id = _file_signer.unsign(request.query_params.get("token", ""), max_age=FILE_TOKEN_MAX_AGE_SECONDS)
        except BadSignature:
            signed_id = None
        if signed_id != str(file_id):
            return Response(
                {"detail": "This link has expired. Reload the page and download the file again."},
                status=status.HTTP_403_FORBIDDEN,
            )
        capstone_file = get_object_or_404(ApexCapstoneFile, id=file_id)
        extension = os.path.splitext(capstone_file.file_name)[1].lower()
        content_type = FILE_RULES[capstone_file.kind].get(extension, (None, None, "application/octet-stream"))[2]

        def stream():
            chunks = ApexCapstoneChunk.objects.filter(file_id=capstone_file.id)
            for index in range(chunks.count()):
                yield bytes(chunks.values_list("data", flat=True).get(index=index))

        response = StreamingHttpResponse(stream(), content_type=content_type)
        response["Content-Length"] = capstone_file.file_size
        response["Content-Disposition"] = content_disposition_header(True, capstone_file.file_name)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class AdminCapstoneView(APIView):
    """GET: the settings and every team's work (admins and monitors). PATCH: change the settings (admins)."""

    permission_classes = [IsAdminOrMonitor]

    def get(self, request):
        capstone = ApexCapstone.current()
        submissions = {item.team_id: item for item in _submissions()}
        members_by_team = {}
        for member in ApexRegistration.objects.filter(team__isnull=False).order_by("-is_leader", "full_name"):
            members_by_team.setdefault(member.team_id, []).append(member)
        teams = []
        for team in ApexTeam.objects.order_by("name"):
            submission = submissions.get(team.id)
            teams.append(
                {
                    "id": team.id,
                    "name": team.name,
                    "members": [
                        {
                            "id": member.id,
                            "full_name": member.full_name,
                            "is_leader": member.is_leader,
                            "can_submit": member.is_leader or member.can_submit_capstone,
                            "can_submit_capstone": member.can_submit_capstone,
                        }
                        for member in members_by_team.get(team.id, [])
                    ],
                    **_submission_card(submission, capstone, request),
                }
            )
        database_bytes = None
        if connection.vendor == "postgresql":
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_database_size(current_database())")
                database_bytes = cursor.fetchone()[0]
        return Response(
            {
                **_capstone_card(capstone),
                "max_total_mb": capstone.max_total_mb,
                "max_team_mb": ApexCapstone.MAX_TEAM_MB,
                "storage": {
                    "capstone_bytes": storage_used_bytes(),
                    "capstone_limit_bytes": ApexCapstone.STORAGE_LIMIT_BYTES,
                    "database_bytes": database_bytes,
                    "database_limit_bytes": ApexCapstone.DATABASE_LIMIT_BYTES,
                },
                "teams": teams,
            }
        )

    def patch(self, request):
        if not request.user.is_admin:
            return Response({"detail": "Only an admin can change this."}, status=status.HTTP_403_FORBIDDEN)
        capstone = ApexCapstone.load()
        data = request.data
        changed = []
        if "title" in data:
            title = str(data["title"] or "").strip()
            if not title or len(title) > TITLE_MAX:
                return _bad(f"Give the capstone a title of at most {TITLE_MAX} characters.")
            capstone.title = title
            changed.append("title")
        if "instructions" in data:
            capstone.instructions = str(data["instructions"] or "").strip()[:DESCRIPTION_MAX]
            changed.append("instructions")
        if "is_open" in data:
            capstone.is_open = bool(data["is_open"])
            changed.append("is_open")
        if "deadline" in data:
            if data["deadline"] in (None, ""):
                capstone.deadline = None
            else:
                parsed = _parse_datetime(data["deadline"])
                if parsed is None:
                    return _bad("Give the deadline as a date and time.")
                capstone.deadline = parsed
            changed.append("deadline")
        if "max_total_mb" in data:
            try:
                size = int(data["max_total_mb"])
            except (TypeError, ValueError):
                size = 0
            if not 1 <= size <= ApexCapstone.MAX_TEAM_MB:
                return _bad(f"The size limit must be between 1 and {ApexCapstone.MAX_TEAM_MB} MB per team.")
            capstone.max_total_mb = size
            changed.append("max_total_mb")
        capstone.save()
        _log_admin_action(request.user, "update_apex_capstone", "ApexCapstone", "1", ", ".join(changed))
        return AdminCapstoneView().get(request)


def _parse_datetime(value):
    try:
        parsed = parse_datetime(str(value))
    except ValueError:
        return None
    if parsed is not None and timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed)
    return parsed


class AdminCapstoneTeamView(APIView):
    """Allow one team to re-upload (change and resubmit its capstone), or take that back."""

    permission_classes = [IsAdminUserRole]

    def patch(self, request, team_id):
        team = get_object_or_404(ApexTeam, id=team_id)
        submission, _ = ApexCapstoneSubmission.objects.get_or_create(team=team)
        submission.unlocked = bool(request.data.get("unlocked"))
        submission.save(update_fields=["unlocked", "updated_at"])
        _log_admin_action(
            request.user, "update_apex_capstone_team", "ApexTeam", str(team.id), f"unlocked={submission.unlocked}"
        )
        return Response({"id": team.id, "unlocked": submission.unlocked})


class AdminCapstoneSubmitterView(APIView):
    """Let any member submit the capstone of their team, or take that back."""

    permission_classes = [IsAdminUserRole]

    def patch(self, request, registration_id):
        registration = get_object_or_404(ApexRegistration, id=registration_id)
        registration.can_submit_capstone = bool(request.data.get("can_submit_capstone"))
        registration.save(update_fields=["can_submit_capstone"])
        _log_admin_action(
            request.user,
            "update_apex_capstone_submitter",
            "ApexRegistration",
            str(registration.id),
            f"can_submit_capstone={registration.can_submit_capstone}",
        )
        return Response({"id": registration.id, "can_submit_capstone": registration.can_submit_capstone})
