from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('apex', '0002_teams_explores_challenges'),
    ]

    operations = [
        migrations.AlterField(
            model_name='apexprogram',
            name='title',
            field=models.CharField(default='FDP Program', max_length=160),
        ),
    ]
