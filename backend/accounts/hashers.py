from django.contrib.auth.hashers import Argon2PasswordHasher


class LightArgon2PasswordHasher(Argon2PasswordHasher):
    """Argon2id with one of the settings OWASP recommends, small enough for a 512 MB server."""

    time_cost = 3
    memory_cost = 12 * 1024
    parallelism = 1
