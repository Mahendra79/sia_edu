from django.db import migrations

# Kept in step with hidden_qubit.PLAY_ONLY when this migration was written.
PLAY_ONLY = ("samples", "vectors", "story", "hint", "hint_used", "shots")


def drop_play_data(apps, schema_editor):
    """Finished Hidden Qubit runs keep only what results need: names, options, answers, guesses,
    points, times and the explanations."""
    Attempt = apps.get_model("apex", "ApexChallengeAttempt")
    runs = Attempt.objects.filter(challenge__kind="hidden_qubit", finished_at__isnull=False)
    for run in runs.iterator():
        if any(key in task for task in run.tasks for key in PLAY_ONLY):
            for task in run.tasks:
                for key in PLAY_ONLY:
                    task.pop(key, None)
            run.save(update_fields=["tasks"])


class Migration(migrations.Migration):
    dependencies = [("apex", "0013_phase_run_challenge")]

    operations = [migrations.RunPython(drop_play_data, migrations.RunPython.noop)]
