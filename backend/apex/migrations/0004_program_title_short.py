from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('apex', '0003_program_title_fdp'),
    ]

    operations = [
        migrations.AlterField(
            model_name='apexprogram',
            name='title',
            field=models.CharField(default='FDP', max_length=160),
        ),
    ]
