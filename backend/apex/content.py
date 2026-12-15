"""The program content every participant sees, kept in memory for a short time.

The portal is opened by everyone at once and refreshed every minute. Without this, each visit
repeats the same queries, which is slow when the database is far from the server.
Anything personal (attempts, opened explores, teams) is never kept here.
"""

from types import SimpleNamespace

from django.core.cache import cache
from django.db import transaction
from django.db.models.signals import m2m_changed, post_delete, post_save
from django.dispatch import receiver

from apex.models import ApexActivity, ApexChallenge, ApexExplore, ApexProgram, ApexQuiz, ApexTeam
from apex.progress import all_explores

CACHE_KEY = "apex-shared-content"
# An edit clears this at once in the process that made it; other processes follow within this time.
CACHE_SECONDS = 30


def shared_content() -> SimpleNamespace:
    content = cache.get(CACHE_KEY)
    if content is None:
        content = SimpleNamespace(
            program=ApexProgram.load(),
            # Without the questions: they are large, and must not reach a participant from here.
            quizzes=[
                SimpleNamespace(
                    id=quiz.id,
                    title=quiz.title,
                    date=quiz.date,
                    duration_minutes=quiz.duration_minutes,
                    question_count=quiz.question_count,
                    show_answers=quiz.show_answers,
                )
                for quiz in ApexQuiz.objects.filter(is_published=True)
            ],
            activities=list(ApexActivity.objects.all()),
            explores=all_explores(),
            challenges=list(ApexChallenge.objects.all()),
        )
        cache.set(CACHE_KEY, content, CACHE_SECONDS)
    return content


def clear_shared_content(**_kwargs) -> None:
    cache.delete(CACHE_KEY)
    # Again after the commit, in case someone loaded the old content in between.
    transaction.on_commit(lambda: cache.delete(CACHE_KEY))


for _model in (ApexProgram, ApexQuiz, ApexActivity, ApexExplore, ApexChallenge, ApexTeam):
    receiver([post_save, post_delete], sender=_model, dispatch_uid=f"apex-content-{_model.__name__}")(
        clear_shared_content
    )
receiver(m2m_changed, sender=ApexExplore.teams.through, dispatch_uid="apex-content-explore-teams")(clear_shared_content)
