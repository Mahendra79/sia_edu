from django.db import migrations


def add_challenge(apps, schema_editor):
    apps.get_model("apex", "ApexChallenge").objects.create(
        title="Target the Qubit State",
        description="Turn your qubit onto each target, using as few gates as you can.",
        kind="qubit_target",
    )


class Migration(migrations.Migration):

    dependencies = [
        ("apex", "0005_qubit_target_challenge"),
    ]

    operations = [
        migrations.RunPython(add_challenge, migrations.RunPython.noop),
    ]
