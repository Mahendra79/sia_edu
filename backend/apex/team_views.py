import random

from django.core.signing import BadSignature, TimestampSigner
from django.db import transaction
from django.http import HttpResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from accounts.permissions import IsAdminUserRole
from apex.challenge_views import challenge_card
from apex.models import ApexChallenge, ApexChallengeAttempt, ApexExplore, ApexExploreOpen, ApexRegistration, ApexTeam
from apex.permissions import IsAdminOrMonitor
from apex.progress import (
    all_explores,
    is_assigned,
    explore_day,
    is_explore_visible,
    is_open,
    led_team_ids,
    opened_explore_ids,
    participant_progress,
    performance_key,
    today,
)
from apex.serializers import (
    ApexChallengeSerializer,
    ApexExploreAdminSerializer,
    ApexRegistrationSerializer,
    ApexTeamSerializer,
    AutoTeamsSerializer,
    TeamAssignmentSerializer,
)
from courses.views import _log_admin_action

EXPLORE_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 12
_explore_signer = TimestampSigner(salt="apex-explore")


def explore_url(explore, user, request) -> str:
    token = _explore_signer.sign(f"{explore.id}:{user.id}")
    return request.build_absolute_uri(f"{reverse('apex-explore-open', args=[explore.id])}?token={token}")


def team_sections(registration, request, content) -> dict:
    """The role, team, explore and challenge parts of the participant page.

    An admin without a registration gets a preview with everything open.
    """
    explores = [explore for explore in content.explores if is_explore_visible(explore)]
    runs = {run.challenge_id: run for run in ApexChallengeAttempt.objects.filter(user=request.user, is_practice=False)}
    for run in runs.values():
        run.close_if_expired()
    is_preview = registration is None
    current_day = today()
    challenges = [
        challenge_card(challenge, runs.get(challenge.id), is_preview)
        for challenge in content.challenges
        if challenge.date is None or challenge.date <= current_day
    ]
    if is_preview:
        return {
            "role": "admin",
            "team": None,
            "explores": [_explore_card(explore, True, False, request) for explore in explores],
            "waiting_for_leader": False,
            "challenges": {"unlocked": True, "items": challenges},
        }

    members = (
        list(registration.team.members.order_by("-is_leader", "full_name")) if registration.team_id else []
    )
    # Only this person's own team matters here.
    led_teams = {registration.team_id} if any(member.is_leader for member in members) else set()
    opened = opened_explore_ids(registration)
    now = timezone.now()
    cards = [
        _explore_card(explore, is_open(explore, registration, led_teams), explore.id in opened, request)
        for explore in explores
        # A scheduled page is not shown at all before its time, so nobody sees it waiting locked.
        if is_assigned(explore, registration) and (explore.opens_at is None or explore.opens_at <= now)
    ]
    return {
        "role": "leader" if registration.is_leader and registration.team_id else "participant",
        "team": _team_card(registration, members),
        "explores": cards,
        "waiting_for_leader": registration.team_id not in led_teams,
        "challenges": {
            "unlocked": any(card["available"] for card in challenges),
            "items": challenges,
        },
    }


def _explore_card(explore, available, opened, request):
    return {
        "id": explore.id,
        "title": explore.title,
        "description": explore.description,
        "opens_at": explore.opens_at,
        # Shown under this day of the program; without one, in the Explore section.
        "date": explore_day(explore),
        "available": available or opened,
        "opened": opened,
        "url": explore_url(explore, request.user, request) if available or opened else "",
    }


def _team_card(registration, members):
    if not registration.team_id:
        return None
    leader = next((member.full_name for member in members if member.is_leader), "")
    card = {"name": registration.team.name, "leader": leader, "size": len(members)}
    if registration.is_leader:
        # Contact details stay with the admin; a leader sees who is in the team and how far they are.
        progress = participant_progress(members)
        card["members"] = [
            {
                "id": member.id,
                "full_name": member.full_name,
                "designation": member.designation,
                "qualification": member.qualification,
                "organization": member.organization,
                "is_leader": member.is_leader,
                "explores_opened": progress[member.id]["explores_opened"],
                "explores_total": progress[member.id]["explores_total"],
                "quizzes_taken": progress[member.id]["quizzes_taken"],
                "quizzes_total": progress[member.id]["quizzes_total"],
            }
            for member in members
        ]
    return card


class ExploreOpenView(APIView):
    """Opens an explore in a new tab and records that this person opened it. It is a plain
    link, so the signed token identifies the person instead of a login header."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request, explore_id):
        try:
            value = _explore_signer.unsign(
                request.query_params.get("token", ""), max_age=EXPLORE_TOKEN_MAX_AGE_SECONDS
            )
        except BadSignature:
            value = ""
        signed_explore, _, user_id = value.partition(":")
        if signed_explore != str(explore_id):
            return Response(
                {"detail": "This link has expired. Reload the Apex Quantum page and open it again."},
                status=status.HTTP_403_FORBIDDEN,
            )
        explore = get_object_or_404(ApexExplore, id=explore_id)
        user = get_object_or_404(User, id=user_id, is_active=True)
        registration = ApexRegistration.objects.filter(user=user).first()
        if registration:
            already_opened = ApexExploreOpen.objects.filter(registration=registration, explore=explore).exists()
            if not already_opened:
                if not (is_assigned(explore, registration) and is_open(explore, registration, led_team_ids())):
                    return Response({"detail": "This explore is not open yet."}, status=status.HTTP_403_FORBIDDEN)
                ApexExploreOpen.objects.get_or_create(registration=registration, explore=explore)
        elif not user.is_admin:
            return Response({"detail": "Register for the program first."}, status=status.HTTP_403_FORBIDDEN)

        if explore.link:
            return HttpResponseRedirect(explore.link)
        response = HttpResponse(bytes(explore.content), content_type="text/html; charset=utf-8")
        # Uploaded pages run their scripts, but isolated from this server's own pages and logins.
        response["Content-Security-Policy"] = (
            "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
        )
        response["Cache-Control"] = "no-store"
        return response


class AdminPeopleView(APIView):
    permission_classes = [IsAdminOrMonitor]

    def get(self, request):
        registrations = list(ApexRegistration.objects.select_related("user"))
        progress = participant_progress(registrations)
        rows = ApexRegistrationSerializer(registrations, many=True).data
        # Contact details stay with the admin.
        hidden = {} if request.user.is_admin else {"email": "", "mobile": "", "username": ""}
        return Response([{**row, **hidden, **progress[row["id"]]} for row in rows])


class AdminPersonView(APIView):
    permission_classes = [IsAdminUserRole]

    @transaction.atomic
    def patch(self, request, registration_id):
        """Move someone to a team, make them its leader, or make them a monitor. A team has one leader at a time."""
        registration = get_object_or_404(ApexRegistration.objects.select_for_update(), id=registration_id)
        serializer = TeamAssignmentSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if "team" in data and data["team"] != registration.team:
            registration.team = data["team"]
            registration.is_leader = False
        if "is_leader" in data:
            if data["is_leader"] and not registration.team_id:
                return Response({"detail": "Add this person to a team first."}, status=status.HTTP_400_BAD_REQUEST)
            if data["is_leader"]:
                ApexRegistration.objects.filter(team_id=registration.team_id, is_leader=True).update(is_leader=False)
            registration.is_leader = data["is_leader"]
        registration.is_monitor = data.get("is_monitor", registration.is_monitor)
        registration.save(update_fields=["team", "is_leader", "is_monitor"])
        _log_admin_action(
            request.user,
            "assign_apex_team",
            "ApexRegistration",
            str(registration.id),
            f"team={registration.team_id} leader={registration.is_leader} monitor={registration.is_monitor}",
        )
        return Response(ApexRegistrationSerializer(registration).data)

    def delete(self, request, registration_id):
        registration = get_object_or_404(ApexRegistration, id=registration_id)
        _log_admin_action(
            request.user, "delete_apex_registration", "ApexRegistration", str(registration_id), registration.full_name
        )
        registration.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class _AdminListView(APIView):
    """List and create for one model; subclasses name the model and serializer."""

    permission_classes = [IsAdminOrMonitor]
    serializer_class = None
    target = ""

    def get_queryset(self):
        raise NotImplementedError

    def get(self, request):
        return Response(self.serializer_class(self.get_queryset(), many=True, context={"request": request}).data)

    def post(self, request):
        serializer = self.serializer_class(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        item = serializer.save()
        _log_admin_action(request.user, f"create_{self.target.lower()}", self.target, str(item.id), str(item))
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class _AdminDetailView(APIView):
    permission_classes = [IsAdminUserRole]
    serializer_class = None
    model = None

    def patch(self, request, item_id):
        item = get_object_or_404(self.model, id=item_id)
        serializer = self.serializer_class(item, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        name = self.model.__name__
        _log_admin_action(request.user, f"update_{name.lower()}", name, str(item_id), str(item))
        return Response(serializer.data)

    def before_delete(self, item):
        pass

    @transaction.atomic
    def delete(self, request, item_id):
        item = get_object_or_404(self.model, id=item_id)
        name = self.model.__name__
        _log_admin_action(request.user, f"delete_{name.lower()}", name, str(item_id), str(item))
        self.before_delete(item)
        item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminTeamsView(_AdminListView):
    serializer_class = ApexTeamSerializer
    target = "ApexTeam"

    def get_queryset(self):
        return ApexTeam.objects.all()


class AdminTeamDetailView(_AdminDetailView):
    serializer_class = ApexTeamSerializer
    model = ApexTeam

    def before_delete(self, item):
        # An explore with no teams is for everyone, so losing its only team would show it to all.
        for explore in item.explores.defer("content").prefetch_related("teams"):
            if len(explore.teams.all()) == 1:
                raise ValidationError(
                    {"detail": f'The explore "{explore.title}" is only for this team. Change its teams or delete it first.'}
                )
        item.members.update(is_leader=False)


class AdminAutoTeamsView(APIView):
    """Forms teams from everyone who has none. Existing teams are never changed."""

    permission_classes = [IsAdminUserRole]

    @transaction.atomic
    def post(self, request):
        serializer = AutoTeamsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        options = serializer.validated_data
        people = list(ApexRegistration.objects.select_for_update().filter(team__isnull=True))
        if not people:
            return Response({"detail": "Everyone is already in a team."}, status=status.HTTP_400_BAD_REQUEST)

        progress = participant_progress(people)
        people.sort(key=lambda person: performance_key(progress[person.id]))
        team_count = -(-len(people) // options["team_size"])
        if options["method"] == "similar":
            size, extra = divmod(len(people), team_count)
            groups, start = [], 0
            for index in range(team_count):
                end = start + size + (index < extra)
                groups.append(people[start:end])
                start = end
        else:
            if options["method"] == "random":
                random.shuffle(people)
            # Dealt back and forth (1 2 3, 3 2 1, ...), so each team gets a fair share of strong people.
            groups = [[] for _ in range(team_count)]
            for position, person in enumerate(people):
                lap, seat = divmod(position, team_count)
                groups[seat if lap % 2 == 0 else team_count - 1 - seat].append(person)

        taken_names = {name.lower() for name in ApexTeam.objects.values_list("name", flat=True)}
        number = 0
        for group in groups:
            number += 1
            while f"team {number}" in taken_names:
                number += 1
            team = ApexTeam.objects.create(name=f"Team {number}")
            leader = min(group, key=lambda person: performance_key(progress[person.id]))
            for person in group:
                person.team = team
                person.is_leader = options["pick_leaders"] and person is leader
            ApexRegistration.objects.bulk_update(group, ["team", "is_leader"])
        _log_admin_action(request.user, "auto_form_apex_teams", "ApexTeam", "", f"teams={len(groups)}")
        return Response({"teams_created": len(groups), "people_assigned": len(people)}, status=status.HTTP_201_CREATED)


class AdminExploresView(_AdminListView):
    serializer_class = ApexExploreAdminSerializer
    target = "ApexExplore"

    def get_queryset(self):
        return all_explores()


class AdminExploreDetailView(_AdminDetailView):
    serializer_class = ApexExploreAdminSerializer
    model = ApexExplore


class AdminChallengesView(_AdminListView):
    serializer_class = ApexChallengeSerializer
    target = "ApexChallenge"

    def get_queryset(self):
        return ApexChallenge.objects.all()


class AdminChallengeDetailView(_AdminDetailView):
    serializer_class = ApexChallengeSerializer
    model = ApexChallenge
