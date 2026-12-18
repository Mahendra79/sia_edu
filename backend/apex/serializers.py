import os
import re

from django.db import transaction
from rest_framework import serializers

from apex.models import (
    ApexActivity,
    ApexActivityChunk,
    ApexChallenge,
    ApexExplore,
    ApexProgram,
    ApexQuiz,
    ApexRegistration,
    ApexTeam,
)

MAX_PROGRAM_DAYS = 60
MAX_QUESTIONS = 100
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_HTML_BYTES = 5 * 1024 * 1024
EXTENSIONS_BY_KIND = {
    ApexActivity.KIND_PPT: (".ppt", ".pptx"),
    ApexActivity.KIND_PDF: (".pdf",),
    ApexActivity.KIND_COLAB: (".ipynb",),
}


class ApexProgramSerializer(serializers.ModelSerializer):
    class Meta:
        model = ApexProgram
        fields = ("title", "tagline", "venue", "start_date", "end_date", "registration_open")

    def validate(self, attrs):
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        if end and not start:
            raise serializers.ValidationError({"start_date": "Set a start date as well."})
        if start and end:
            if end < start:
                raise serializers.ValidationError({"end_date": "End date must be on or after the start date."})
            if (end - start).days >= MAX_PROGRAM_DAYS:
                raise serializers.ValidationError(
                    {"end_date": f"The program can run for at most {MAX_PROGRAM_DAYS} days."}
                )
        return attrs


class ApexRegistrationSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)

    class Meta:
        model = ApexRegistration
        fields = (
            "id",
            "username",
            "full_name",
            "organization",
            "designation",
            "qualification",
            "email",
            "mobile",
            "team",
            "is_leader",
            "is_monitor",
            "created_at",
        )
        # Teams, leaders and monitors are set by the admin, never by the registration form.
        read_only_fields = ("id", "team", "is_leader", "is_monitor", "created_at")
        extra_kwargs = {"qualification": {"required": True, "allow_blank": False}}

    def validate_mobile(self, value):
        value = re.sub(r"[\s\-()]", "", value)
        if value and not re.fullmatch(r"\+?\d{10,15}", value):
            raise serializers.ValidationError("Enter a valid mobile number, or leave it empty.")
        return value


class QuestionSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=2000)
    options = serializers.ListField(child=serializers.CharField(max_length=500), min_length=2, max_length=6)
    correct = serializers.IntegerField(min_value=0)

    def validate(self, attrs):
        if attrs["correct"] >= len(attrs["options"]):
            raise serializers.ValidationError("Mark one of the options as correct.")
        return attrs


class ApexQuizAdminSerializer(serializers.ModelSerializer):
    attempt_count = serializers.IntegerField(read_only=True, default=0)
    question_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = ApexQuiz
        fields = (
            "id",
            "title",
            "date",
            "duration_minutes",
            "questions",
            "question_count",
            "is_published",
            "show_answers",
            "jumbled",
            "attempt_count",
        )
        read_only_fields = ("id",)

    def validate_questions(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Questions must be a list.")
        if len(value) > MAX_QUESTIONS:
            raise serializers.ValidationError(f"A quiz can have at most {MAX_QUESTIONS} questions.")
        cleaned = []
        for number, item in enumerate(value, start=1):
            question = QuestionSerializer(data=item)
            if not question.is_valid():
                raise serializers.ValidationError(
                    f"Question {number}: fill in the question and every option, and mark the correct one."
                )
            cleaned.append(dict(question.validated_data))
        return cleaned

    def validate(self, attrs):
        published = attrs.get("is_published", getattr(self.instance, "is_published", False))
        questions = attrs.get("questions", getattr(self.instance, "questions", []))
        if published and not questions:
            raise serializers.ValidationError({"questions": "Add at least one question before publishing."})
        return attrs


class ApexActivityAdminSerializer(serializers.ModelSerializer):
    file = serializers.FileField(write_only=True, required=False)

    class Meta:
        model = ApexActivity
        fields = ("id", "title", "description", "date", "kind", "link", "file", "file_name", "file_size")
        read_only_fields = ("id", "file_name", "file_size")

    def validate_link(self, value):
        if value and not value.lower().startswith(("https://", "http://")):
            raise serializers.ValidationError("Enter a web link starting with https://")
        return value

    def validate(self, attrs):
        if self.instance:
            # The material itself is fixed once added; only its details can be corrected.
            for field in ("file", "link", "kind"):
                attrs.pop(field, None)
            return attrs

        upload = attrs.get("file")
        if bool(upload) == bool(attrs.get("link")):
            raise serializers.ValidationError({"file": "Add either a file or a link."})
        if upload:
            allowed = EXTENSIONS_BY_KIND[attrs["kind"]]
            if os.path.splitext(upload.name)[1].lower() not in allowed:
                raise serializers.ValidationError({"file": f"Choose a {' or '.join(allowed)} file."})
            if upload.size > MAX_UPLOAD_BYTES:
                limit = MAX_UPLOAD_BYTES // (1024 * 1024)
                raise serializers.ValidationError(
                    {"file": f"The file must be {limit} MB or smaller. Share a link instead."}
                )
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        upload = validated_data.pop("file", None)
        if upload:
            stem, extension = os.path.splitext(upload.name)
            validated_data["file_name"] = f"{stem[:200]}{extension}"
            validated_data["file_size"] = upload.size
        activity = super().create(validated_data)
        if upload:
            # Not upload.chunks(): for small uploads that returns the whole file as one piece.
            upload.seek(0)
            index = 0
            while data := upload.read(ApexActivityChunk.SIZE):
                ApexActivityChunk.objects.create(activity=activity, index=index, data=data)
                index += 1
        return activity


class ApexTeamSerializer(serializers.ModelSerializer):
    class Meta:
        model = ApexTeam
        fields = ("id", "name")


class TeamAssignmentSerializer(serializers.Serializer):
    team = serializers.PrimaryKeyRelatedField(queryset=ApexTeam.objects.all(), allow_null=True)
    is_leader = serializers.BooleanField()
    is_monitor = serializers.BooleanField()


class AutoTeamsSerializer(serializers.Serializer):
    team_size = serializers.IntegerField(min_value=2, max_value=50)
    method = serializers.ChoiceField(choices=("balanced", "similar", "random"))
    pick_leaders = serializers.BooleanField(default=False)


class ApexExploreAdminSerializer(serializers.ModelSerializer):
    file = serializers.FileField(write_only=True, required=False)
    url = serializers.SerializerMethodField()

    class Meta:
        model = ApexExplore
        fields = ("id", "title", "description", "link", "file", "file_name", "opens_at", "teams", "url")
        read_only_fields = ("id", "file_name")
        extra_kwargs = {"teams": {"required": False, "allow_empty": True}}

    def get_url(self, explore):
        from apex.team_views import explore_url

        request = self.context["request"]
        return explore_url(explore, request.user, request)

    def validate(self, attrs):
        if self.instance:
            for field in ("file", "link"):
                attrs.pop(field, None)
            return attrs
        upload = attrs.get("file")
        if bool(upload) == bool(attrs.get("link")):
            raise serializers.ValidationError({"file": "Add either an HTML file or a link."})
        if upload:
            if os.path.splitext(upload.name)[1].lower() not in (".html", ".htm"):
                raise serializers.ValidationError({"file": "Choose an .html file."})
            if upload.size > MAX_HTML_BYTES:
                raise serializers.ValidationError({"file": "The HTML file must be 5 MB or smaller."})
        return attrs

    def create(self, validated_data):
        upload = validated_data.pop("file", None)
        if upload:
            validated_data["file_name"] = upload.name[-255:]
            validated_data["content"] = upload.read()
        return super().create(validated_data)


class ApexChallengeSerializer(serializers.ModelSerializer):
    class Meta:
        model = ApexChallenge
        fields = ("id", "title", "description", "kind", "duration_minutes", "is_active", "unlimited_tries", "vs_computer", "date")

    def update(self, instance, validated_data):
        # Results belong to the kind they were played as.
        validated_data.pop("kind", None)
        return super().update(instance, validated_data)
