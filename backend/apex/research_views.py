"""Rising Researcher: an optional research idea each participant can submit and later edit,
with an optional supporting document (PDF or DOCX, up to 1 MB)."""

import os
import zipfile

from django.core.signing import BadSignature, TimestampSigner
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminUserRole
from apex.models import ApexResearchIdea, ApexResearchSettings
from apex.permissions import IsAdminOrMonitor
from apex.views import IsApexParticipant
from courses.views import _log_admin_action

TITLE_MAX = 200
FILE_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 12
_file_signer = TimestampSigner(salt="apex-research-file")
CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
TYPE_LABELS = dict(ApexResearchIdea.TYPE_CHOICES)


def _bad(message):
    return Response({"detail": message}, status=status.HTTP_400_BAD_REQUEST)


def _file_problem(upload):
    extension = os.path.splitext(upload.name)[1].lower()
    if extension not in CONTENT_TYPES:
        return "Choose a PDF or DOCX file."
    if upload.size > ApexResearchIdea.FILE_MAX_BYTES:
        return f"The document is {upload.size / (1024 * 1024):.1f} MB. It must be 1 MB or smaller."
    upload.seek(0)
    head = upload.read(8)
    upload.seek(0)
    real = head.startswith(b"%PDF") if extension == ".pdf" else head.startswith(b"PK\x03\x04")
    if real and extension == ".docx":
        # Reads only the list of names inside; nothing is unpacked.
        try:
            real = any(name.startswith("word/") for name in zipfile.ZipFile(upload).namelist())
        except zipfile.BadZipFile:
            real = False
        finally:
            upload.seek(0)
    if not real:
        return f"This is not a real {extension} file. Save it again as {extension} and upload that."
    return None


def _person(idea):
    registration = getattr(idea.user, "apex_registration", None)
    return {
        "name": registration.full_name if registration else idea.user.name,
        "organization": registration.organization if registration else "",
        "designation": registration.designation if registration else "",
        "email": idea.user.email,
    }


def _idea_card(idea, request):
    url = ""
    if idea.file_name:
        token = _file_signer.sign(str(idea.id))
        url = request.build_absolute_uri(f"{reverse('apex-research-file', args=[idea.id])}?token={token}")
    return {
        "id": idea.id,
        "title": idea.title,
        "researcher_type": idea.researcher_type,
        "researcher_type_label": TYPE_LABELS.get(idea.researcher_type, ""),
        "abstract": idea.abstract,
        "file_name": idea.file_name,
        "file_size": idea.file_size,
        "file_url": url,
        "created_at": idea.created_at,
        "updated_at": idea.updated_at,
    }


def _settings_card(settings_row):
    return {
        "is_active": settings_row.is_active,
        "closes_at": settings_row.closes_at,
        "accepting": settings_row.accepting,
    }


def research_summary(user) -> dict | None:
    """The part shown on the participant page; None hides Rising Researcher there."""
    settings_row = ApexResearchSettings.current()
    if not settings_row.is_active and not user.is_admin:
        return None
    return {**_settings_card(settings_row), "submitted": ApexResearchIdea.objects.filter(user=user).exists()}


def _ideas():
    # The documents stay in the database until someone downloads one.
    return ApexResearchIdea.objects.defer("file_data").select_related("user__apex_registration")


class ResearchIdeaView(APIView):
    """GET the participant's own idea (or null), POST to submit it or save changes."""

    permission_classes = [IsApexParticipant]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        settings_row = ApexResearchSettings.current()
        if not settings_row.is_active and not request.user.is_admin:
            return Response({"detail": "Rising Researcher is not available right now."}, status=404)
        idea = _ideas().filter(user=request.user).first()
        return Response(
            {
                **_settings_card(settings_row),
                "idea": _idea_card(idea, request) if idea else None,
                "types": [{"value": value, "label": label} for value, label in ApexResearchIdea.TYPE_CHOICES],
                "abstract_max": ApexResearchIdea.ABSTRACT_MAX,
                "file_max_bytes": ApexResearchIdea.FILE_MAX_BYTES,
            }
        )

    def post(self, request):
        settings_row = ApexResearchSettings.current()
        # Admins can still try it while it is closed or hidden.
        if not settings_row.accepting and not request.user.is_admin:
            if not settings_row.is_active:
                return Response({"detail": "Rising Researcher is not available right now."}, status=404)
            return _bad("Submissions are closed, so ideas can no longer be submitted or changed.")
        title = str(request.data.get("title", "")).strip()
        researcher_type = str(request.data.get("researcher_type", ""))
        # Browsers send line breaks as two characters; count them as one, like the page does.
        abstract = str(request.data.get("abstract", "")).replace("\r\n", "\n").strip()
        upload = request.FILES.get("file")
        if not title:
            return _bad("Add a title.")
        if len(title) > TITLE_MAX:
            return _bad(f"The title can be at most {TITLE_MAX} characters.")
        if researcher_type not in TYPE_LABELS:
            return _bad("Choose Student researcher or Faculty researcher.")
        if not abstract:
            return _bad("Add the abstract of your idea.")
        if len(abstract) > ApexResearchIdea.ABSTRACT_MAX:
            return _bad(f"The abstract can be at most {ApexResearchIdea.ABSTRACT_MAX} characters.")
        if upload:
            problem = _file_problem(upload)
            if problem:
                return _bad(problem)

        idea = ApexResearchIdea.objects.filter(user=request.user).first() or ApexResearchIdea(user=request.user)
        idea.title = title
        idea.researcher_type = researcher_type
        idea.abstract = abstract
        if upload:
            stem, extension = os.path.splitext(upload.name)
            idea.file_name = f"{stem[:200]}{extension.lower()}"
            idea.file_size = upload.size
            idea.file_data = upload.read()
        elif str(request.data.get("remove_file", "")).lower() == "true":
            idea.file_name, idea.file_size, idea.file_data = "", 0, None
        idea.save()
        return Response({"idea": _idea_card(_ideas().get(pk=idea.pk), request)})


class ResearchIdeaFileView(APIView):
    """Streams the supporting document. Opened as a plain link, so access comes from the signed
    token given only to the person who submitted it, admins and monitors."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request, idea_id):
        try:
            signed_id = _file_signer.unsign(request.query_params.get("token", ""), max_age=FILE_TOKEN_MAX_AGE_SECONDS)
        except BadSignature:
            signed_id = None
        if signed_id != str(idea_id):
            return Response(
                {"detail": "This link has expired. Reload the page and open the document again."},
                status=status.HTTP_403_FORBIDDEN,
            )
        idea = get_object_or_404(ApexResearchIdea.objects.exclude(file_name=""), id=idea_id)
        extension = os.path.splitext(idea.file_name)[1].lower()
        response = HttpResponse(bytes(idea.file_data), content_type=CONTENT_TYPES.get(extension, "application/octet-stream"))
        response["Content-Disposition"] = content_disposition_header(extension != ".pdf", idea.file_name)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class AdminResearchIdeasView(APIView):
    """GET: the settings and every idea (admins and monitors). PATCH: change the settings (admins)."""

    permission_classes = [IsAdminOrMonitor]

    def get(self, request):
        return Response(
            {
                **_settings_card(ApexResearchSettings.current()),
                "ideas": [{**_idea_card(idea, request), **_person(idea)} for idea in _ideas()],
            }
        )

    def patch(self, request):
        if not request.user.is_admin:
            return Response({"detail": "Only an admin can change this."}, status=status.HTTP_403_FORBIDDEN)
        settings_row = ApexResearchSettings.load()
        changed = []
        if "is_active" in request.data:
            settings_row.is_active = bool(request.data["is_active"])
            changed.append(f"is_active={settings_row.is_active}")
        if "closes_at" in request.data:
            value = request.data["closes_at"]
            if value in (None, ""):
                settings_row.closes_at = None
            else:
                try:
                    parsed = parse_datetime(str(value))
                except ValueError:
                    parsed = None
                if parsed is None:
                    return _bad("Give the closing time as a date and time.")
                settings_row.closes_at = parsed if timezone.is_aware(parsed) else timezone.make_aware(parsed)
            changed.append(f"closes_at={settings_row.closes_at}")
        settings_row.save()
        _log_admin_action(request.user, "update_apex_research_settings", "ApexResearchSettings", "1", ", ".join(changed))
        return self.get(request)


class AdminResearchIdeaDetailView(APIView):
    permission_classes = [IsAdminUserRole]

    def delete(self, request, idea_id):
        idea = get_object_or_404(_ideas(), id=idea_id)
        _log_admin_action(request.user, "delete_apex_research_idea", "ApexResearchIdea", str(idea.id), idea.title)
        idea.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
