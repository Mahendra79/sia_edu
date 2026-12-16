import datetime

from django.db import migrations, models


def add_challenge(apps, schema_editor):
    # Locked until an admin ticks Active, like every new challenge.
    apps.get_model("apex", "ApexChallenge").objects.create(
        title="Phase Run",
        description=(
            "You are a qubit in a maze. Every gate you walk over changes your state. "
            "Reach the exit in the right state, in as few steps as you can."
        ),
        kind="phase_run",
        date=datetime.date(2026, 12, 16),
        duration_minutes=20,
    )


def remove_challenge(apps, schema_editor):
    apps.get_model("apex", "ApexChallenge").objects.filter(kind="phase_run").delete()


class Migration(migrations.Migration):

    dependencies = [
        ("apex", "0012_challenge_leave_count"),
    ]

    operations = [
        migrations.AlterField(
            model_name="apexchallenge",
            name="kind",
            field=models.CharField(
                choices=[
                    ("text", "Text only"),
                    ("qubit_target", "Target the qubit state"),
                    ("hidden_qubit", "The hidden qubit"),
                    ("phase_run", "Phase Run"),
                ],
                default="text",
                max_length=20,
            ),
        ),
        migrations.RunPython(add_challenge, remove_challenge),
    ]
