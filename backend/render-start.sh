#!/usr/bin/env bash
set -euo pipefail

python manage.py migrate --noinput

if [ "${RUN_SEED_COURSES:-false}" = "true" ]; then
  python manage.py seed_courses
fi

python manage.py collectstatic --noinput

# gthread workers: each worker process serves GUNICORN_THREADS requests at once, so one
# slow request (PDF download, LLM call, cold DB) no longer blocks every other user.
# Defaults fit the free 512 MB instance with a tenth of a processor: one process uses half
# the memory of two and starts faster. Raise WEB_CONCURRENCY on bigger plans
# (roughly 1 worker per 256 MB of RAM when CHATBOT_LOCAL_EMBEDDINGS is off).
# A worker restart takes a small server many seconds, and 60 people send over 1000 requests
# during one quiz, so restarts are kept rare.
exec gunicorn config.wsgi:application \
  --bind 0.0.0.0:${PORT:-8000} \
  --worker-class gthread \
  --workers ${WEB_CONCURRENCY:-1} \
  --threads ${GUNICORN_THREADS:-12} \
  --timeout ${GUNICORN_TIMEOUT:-120} \
  --keep-alive 5 \
  --max-requests ${GUNICORN_MAX_REQUESTS:-20000} \
  --max-requests-jitter 1000
