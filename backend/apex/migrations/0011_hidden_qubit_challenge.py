import datetime

from django.db import migrations, models


def add_challenge(apps, schema_editor):
    # Locked until an admin ticks Active, like every new challenge.
    apps.get_model("apex", "ApexChallenge").objects.create(
        title="The Hidden Qubit",
        description="A qubit is hidden in a box. Measure it in Z, X and Y, and work out what is inside.",
        kind="hidden_qubit",
        date=datetime.date(2026, 12, 15),
    )


class Migration(migrations.Migration):

    dependencies = [
        ("apex", "0010_quiz_show_answers"),
    ]

    operations = [
        migrations.AddField(
            model_name="apexchallenge",
            name="date",
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name="apexchallenge",
            name="kind",
            field=models.CharField(
                choices=[
                    ("text", "Text only"),
                    ("qubit_target", "Target the qubit state"),
                    ("hidden_qubit", "The hidden qubit"),
                ],
                default="text",
                max_length=20,
            ),
        ),
        migrations.RunPython(add_challenge, migrations.RunPython.noop),
    ]
