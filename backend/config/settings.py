import os
import sys
from importlib.util import find_spec
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlsplit
from urllib.parse import unquote

from dotenv import load_dotenv
from django.core.exceptions import ImproperlyConfigured


BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _split_csv(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


def _dedupe_preserve_order(values: list[str]) -> list[str]:
    deduped: list[str] = []
    for item in values:
        if item not in deduped:
            deduped.append(item)
    return deduped


def _normalize_origin(origin: str) -> str:
    return origin.strip().rstrip("/")


def _origin_from_url(url: str) -> str:
    value = _normalize_origin(url)
    if not value:
        return ""
    parsed = urlsplit(value)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return value


def _normalize_allowed_host(host: str) -> str:
    value = host.strip()
    if not value:
        return ""
    if value == "*" or value.startswith("."):
        return value

    parsed = urlsplit(value if "://" in value else f"//{value}")
    if parsed.hostname:
        return parsed.hostname

    # Fallback for malformed values: keep only hostname fragment.
    return value.split("/")[0].split(":")[0].strip()


def _database_from_url(database_url: str) -> dict:
    parsed = urlsplit(database_url.strip())
    scheme = (parsed.scheme or "").lower()
    if scheme not in {"postgres", "postgresql", "psql"}:
        raise ImproperlyConfigured("DATABASE_URL must use a PostgreSQL scheme (postgres/postgresql).")

    db_name = parsed.path.lstrip("/")
    if not parsed.hostname or not db_name:
        raise ImproperlyConfigured("DATABASE_URL must include host and database name.")

    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": db_name,
        "USER": unquote(parsed.username or ""),
        "PASSWORD": unquote(parsed.password or ""),
        "HOST": parsed.hostname,
        "PORT": str(parsed.port or 5432),
        **_connection_reuse(),
    }


def _connection_reuse() -> dict:
    """How long database connections stay open between requests.

    The development server uses a new thread, and so a new connection, for nearly every
    request. Opening one to a distant database takes seconds, so there they are shared.
    """
    if "runserver" in sys.argv and find_spec("psycopg_pool"):
        pool = {"min_size": 0, "max_size": 8, "max_idle": 120, "timeout": 30}
        # Supabase closes idle connections, so each one is checked before it is used again.
        return {"CONN_MAX_AGE": 0, "CONN_HEALTH_CHECKS": True, "OPTIONS": {"pool": pool}}
    return {"CONN_MAX_AGE": 60}


LOCAL_FRONTEND_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
RENDER_FRONTEND_ORIGINS = ["https://edu.siasoftwareinnovations.com", "https://sia-edu-frontend.onrender.com"]
DEFAULT_CORS_ORIGINS = [*LOCAL_FRONTEND_ORIGINS, *RENDER_FRONTEND_ORIGINS]
DEFAULT_CSRF_TRUSTED_ORIGINS = ["http://127.0.0.1:8000", "http://localhost:8000", *DEFAULT_CORS_ORIGINS]
DEFAULT_ALLOWED_HOSTS = ["127.0.0.1", "localhost", "sia-edu-backend.onrender.com"]


DEBUG = os.getenv("DJANGO_DEBUG", "False").lower() == "true"
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "").strip()
if not SECRET_KEY:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set.")

FRONTEND_BASE_URL = _normalize_origin(os.getenv("FRONTEND_BASE_URL", "http://localhost:5173"))
FRONTEND_ORIGIN = _origin_from_url(FRONTEND_BASE_URL)

frontend_host = _normalize_allowed_host(FRONTEND_ORIGIN)
render_external_hostname = _normalize_allowed_host(os.getenv("RENDER_EXTERNAL_HOSTNAME", ""))
allowed_hosts_from_env = [_normalize_allowed_host(host) for host in _split_csv(os.getenv("DJANGO_ALLOWED_HOSTS", ""))]
ALLOWED_HOSTS = _dedupe_preserve_order(
    [
        host
        for host in [
            *DEFAULT_ALLOWED_HOSTS,
            *allowed_hosts_from_env,
            frontend_host,
            render_external_hostname,
        ]
        if host
    ]
)
if DEBUG:
    for host in ("testserver", "0.0.0.0"):
        if host not in ALLOWED_HOSTS:
            ALLOWED_HOSTS.append(host)

CSRF_TRUSTED_ORIGINS = _dedupe_preserve_order(
    [
        origin
        for origin in [
            *DEFAULT_CSRF_TRUSTED_ORIGINS,
            *[_normalize_origin(origin) for origin in _split_csv(os.getenv("DJANGO_CSRF_TRUSTED_ORIGINS", ""))],
            FRONTEND_ORIGIN,
        ]
        if origin
    ]
)

INSTALLED_APPS = [
    "corsheaders",
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "accounts",
    "courses",
    "payments",
    "analytics",
    "deleted_records",
    "chatbot",
    "apex",
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    "corsheaders.middleware.CorsMiddleware",
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'


DB_ENGINE = os.getenv("DB_ENGINE", "django.db.backends.postgresql")
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if DATABASE_URL:
    DATABASES = {
        "default": _database_from_url(DATABASE_URL)
    }
elif DB_ENGINE == "django.db.backends.sqlite3":
    DATABASES = {
        "default": {
            "ENGINE": DB_ENGINE,
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": DB_ENGINE,
            "NAME": os.getenv("DB_NAME", "SIA_EDU"),
            "USER": os.getenv("DB_USER", "postgres"),
            "PASSWORD": os.getenv("DB_PASSWORD", "postgres"),
            "HOST": os.getenv("DB_HOST", "127.0.0.1"),
            "PORT": os.getenv("DB_PORT", "5432"),
            "CONN_MAX_AGE": 60,
            "OPTIONS": {
                "sslmode": "require",
            },
        }
    }

VECTOR_DATABASE_URL = os.getenv("VECTOR_DATABASE_URL", "").strip()
if VECTOR_DATABASE_URL:
    DATABASES["vector_db"] = _database_from_url(VECTOR_DATABASE_URL)
else:
    DATABASES["vector_db"] = DATABASES["default"]

DATABASE_ROUTERS = ['config.db_router.VectorDatabaseRouter']


AUTH_USER_MODEL = "accounts.User"


# Django's default hash takes about a second of processor time per login, which stalls a small
# server when a class logs in together. Argon2id with these settings (from the OWASP password
# storage guide) is just as strong and takes a fraction of that. Old passwords keep working and
# are converted at the next login. Only the deployed server writes the new format.
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "accounts.hashers.LightArgon2PasswordHasher",
]
if os.getenv("RENDER"):
    PASSWORD_HASHERS.reverse()


AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]


LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True


STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / "staticfiles"

DJANGO_LOG_LEVEL = os.getenv("DJANGO_LOG_LEVEL", "INFO").upper()

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": DJANGO_LOG_LEVEL,
    },
    "loggers": {
        "django.request": {
            "handlers": ["console"],
            "level": "ERROR",
            "propagate": False,
        },
        "django.db.backends": {
            "handlers": ["console"],
            "level": "ERROR",
            "propagate": False,
        },
    },
}
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
SUPABASE_BUCKET = os.getenv("SUPABASE_BUCKET", "").strip()
SUPABASE_PUBLIC_URL = os.getenv("SUPABASE_PUBLIC_URL", "").strip()
SUPABASE_STORAGE_TIMEOUT = int(os.getenv("SUPABASE_STORAGE_TIMEOUT", "20"))
USE_SUPABASE_STORAGE = os.getenv("USE_SUPABASE_STORAGE", "False").lower() == "true"
# Live moves of the Quantum Core duel go through Supabase Realtime: the project URL and its
# public anon (or publishable) key, which can read no table. Empty: the pages ask this server.
APEX_REALTIME_URL = os.getenv("APEX_REALTIME_URL", "").strip().rstrip("/")
APEX_REALTIME_KEY = os.getenv("APEX_REALTIME_KEY", "").strip()

if USE_SUPABASE_STORAGE and SUPABASE_URL and SUPABASE_SERVICE_KEY and SUPABASE_BUCKET and SUPABASE_PUBLIC_URL:
    STORAGES = {
        "default": {"BACKEND": "config.storage.SupabaseStorage"},
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }

CORS_ALLOWED_ORIGINS = _dedupe_preserve_order(
    [
        origin
        for origin in [
            *DEFAULT_CORS_ORIGINS,
            *[_normalize_origin(origin) for origin in _split_csv(os.getenv("CORS_ALLOWED_ORIGINS", ""))],
            FRONTEND_ORIGIN,
        ]
        if origin
    ]
)
CORS_ALLOW_CREDENTIALS = True
if DEBUG:
    CORS_ALLOWED_ORIGIN_REGEXES = [
        r"^http://localhost:\d+$",
        r"^http://127\.0\.0\.1:\d+$",
    ]

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_RESOURCE_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"

if DEBUG:
    SECURE_SSL_REDIRECT = False
    SESSION_COOKIE_SECURE = False
    CSRF_COOKIE_SECURE = False
    SECURE_HSTS_SECONDS = 0
    SECURE_HSTS_INCLUDE_SUBDOMAINS = False
    SECURE_HSTS_PRELOAD = False
else:
    SECURE_SSL_REDIRECT = os.getenv("DJANGO_SECURE_SSL_REDIRECT", "True").lower() == "true"
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.getenv("DJANGO_SECURE_HSTS_SECONDS", "31536000"))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = os.getenv("DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS", "True").lower() == "true"
    SECURE_HSTS_PRELOAD = os.getenv("DJANGO_SECURE_HSTS_PRELOAD", "True").lower() == "true"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "accounts.authentication.SafeJWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    "DEFAULT_PAGINATION_CLASS": "config.pagination.StandardResultsSetPagination",
    "PAGE_SIZE": 10,
    "DEFAULT_THROTTLE_CLASSES": (
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ),
    # "user"/"profile" are counted per account and "anon"/"auth"/"login" per IP address, so a
    # shared login or a whole classroom behind one Wi-Fi shares a single bucket.
    # Override any rate from the environment, e.g. THROTTLE_PROFILE_RATE=300/min.
    "DEFAULT_THROTTLE_RATES": {
        "anon": os.getenv("THROTTLE_ANON_RATE", "600/min"),
        "user": os.getenv("THROTTLE_USER_RATE", "600/min"),
        "auth": os.getenv("THROTTLE_AUTH_RATE", "30/min"),
        # Login and signup: high enough for a class on one Wi-Fi. Guessing one person's
        # password is limited by "login_account", whatever address it comes from.
        "login": os.getenv("THROTTLE_LOGIN_RATE", "150/min"),
        "login_account": os.getenv("THROTTLE_LOGIN_ACCOUNT_RATE", "15/min"),
        # Signup checks the username, email and phone while they are typed, so a class needs many of these.
        "signup_check": os.getenv("THROTTLE_SIGNUP_CHECK_RATE", "600/min"),
        "payments": os.getenv("THROTTLE_PAYMENTS_RATE", "20/min"),
        "webhook": os.getenv("THROTTLE_WEBHOOK_RATE", "60/min"),
        "chatbot": os.getenv("THROTTLE_CHATBOT_RATE", "30/min"),
        "profile": os.getenv("THROTTLE_PROFILE_RATE", "120/min"),
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    # A refresh whose reply never arrives (page closed or reloaded mid-request, slow Wi-Fi) would
    # otherwise leave the browser holding a dead token and log the person out.
    "BLACKLIST_AFTER_ROTATION": False,
    "UPDATE_LAST_LOGIN": True,
}

LESSON_MEDIA_TOKEN_MAX_AGE_SECONDS = int(os.getenv("LESSON_MEDIA_TOKEN_MAX_AGE_SECONDS", str(60 * 60 * 12)))

# Temporarily off: no email is sent and nobody is asked to verify theirs.
# Set EMAIL_ENABLED=true in the environment to turn it back on.
EMAIL_ENABLED = os.getenv("EMAIL_ENABLED", "False").lower() == "true"
EMAIL_BACKEND = os.getenv("EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend")
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "no-reply@sia-edu.local")
EMAIL_HOST = os.getenv("EMAIL_HOST", "")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "True").lower() == "true"
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_TIMEOUT = int(os.getenv("EMAIL_TIMEOUT", "20"))
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
BREVO_SENDER_EMAIL = os.getenv("BREVO_SENDER_EMAIL", DEFAULT_FROM_EMAIL).strip()
BREVO_SENDER_NAME = os.getenv("BREVO_SENDER_NAME", "").strip()
BREVO_API_URL = os.getenv("BREVO_API_URL", "https://api.brevo.com/v3/smtp/email").strip()
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
RESEND_FROM_EMAIL = os.getenv("RESEND_FROM_EMAIL", DEFAULT_FROM_EMAIL).strip()
RESEND_API_URL = os.getenv("RESEND_API_URL", "https://api.resend.com/emails").strip()
AUTH_DEBUG_TOKENS = os.getenv("AUTH_DEBUG_TOKENS", "False").lower() == "true"

WEBSITE_NAME = os.getenv("WEBSITE_NAME", "SIA_EDU")
WEBSITE_LOGO_URL = os.getenv("WEBSITE_LOGO_URL", "https://dummyimage.com/96x96/0b1220/ffffff.png&text=SIA")
WEBSITE_LOGO_PATH = os.getenv("WEBSITE_LOGO_PATH", str((BASE_DIR / ".." / "frontend" / "src" / "assets" / "image.png").resolve()))
CONTACT_EMAIL = os.getenv("CONTACT_EMAIL", DEFAULT_FROM_EMAIL)
COMPANY_LEGAL_NAME = os.getenv("COMPANY_LEGAL_NAME", "SIA Software Innovations Private Limited").strip()
COMPANY_TAGLINE = os.getenv("COMPANY_TAGLINE", "ACCESS BEYOND LIMITS").strip()
COMPANY_ADDRESS_LINE1 = os.getenv("COMPANY_ADDRESS_LINE1", "SIA Software Innovations Private Limited").strip()
COMPANY_ADDRESS_LINE2 = os.getenv("COMPANY_ADDRESS_LINE2", "Andhra Pradesh, India").strip()
COMPANY_ADDRESS_LINE3 = os.getenv("COMPANY_ADDRESS_LINE3", "").strip()
COMPANY_CIN = os.getenv("COMPANY_CIN", "U62013AP2025PTC122642").strip()
COMPANY_DPIIT = os.getenv("COMPANY_DPIIT", "DIPP235818").strip()
COMPANY_GSTIN = os.getenv("COMPANY_GSTIN", "").strip()
INVOICE_CONTACT_EMAIL = os.getenv("INVOICE_CONTACT_EMAIL", "info@siasoftwareinnovations.com").strip()
INVOICE_CONTACT_PHONE = os.getenv("INVOICE_CONTACT_PHONE", "").strip()
INSTAGRAM_LINK = os.getenv("INSTAGRAM_LINK", "https://www.instagram.com/siasoftwareinnovations?igsh=enZrY2JkZDZ3Y2F0")
LINKEDIN_LINK = os.getenv("LINKEDIN_LINK", "https://www.linkedin.com/company/sia-software-innovations-private-limited/")
YOUTUBE_LINK = os.getenv("YOUTUBE_LINK", "https://www.youtube.com/channel/UCljQ1Lrvl_1wO-gcQ0EGuYw")
RAZORPAY_KEY_ID = os.getenv("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")
RAZORPAY_CURRENCY = os.getenv("RAZORPAY_CURRENCY", "inr")
DEFAULT_TAX_RATE = os.getenv("DEFAULT_TAX_RATE", "0.18")
DEV_PAYMENT_MODE = os.getenv("DEV_PAYMENT_MODE", "False").lower() == "true"
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_CHAT_MODEL = os.getenv("GROQ_CHAT_MODEL", "llama-3.1-8b-instant").strip()
GROQ_API_URL = os.getenv("GROQ_API_URL", "https://api.groq.com/openai/v1/chat/completions").strip()
CHATBOT_MAX_HISTORY = int(os.getenv("CHATBOT_MAX_HISTORY", "8"))
CHATBOT_MAX_TOKENS = int(os.getenv("CHATBOT_MAX_TOKENS", "420"))
CHATBOT_RAG_CACHE_TTL = int(os.getenv("CHATBOT_RAG_CACHE_TTL", "300"))
# The local sentence-transformers model pulls in torch (several hundred MB of RAM per
# gunicorn worker), which crashes small Render instances. Off by default on Render
# (Render sets RENDER=true); the chatbot then uses keyword retrieval instead.
CHATBOT_LOCAL_EMBEDDINGS = os.getenv(
    "CHATBOT_LOCAL_EMBEDDINGS",
    "False" if os.getenv("RENDER") else "True",
).lower() == "true"

CHATBOT_LLM_PROVIDER = os.getenv("CHATBOT_LLM_PROVIDER", "ollama").strip()
LOCAL_LLM_BASE_URL = os.getenv("LOCAL_LLM_BASE_URL", "http://localhost:11434/v1").strip()
LOCAL_LLM_MODEL = os.getenv("LOCAL_LLM_MODEL", "llama3.2:latest").strip()
LOCAL_LLM_API_KEY = os.getenv("LOCAL_LLM_API_KEY", "ollama").strip()

# Gemini Multi-API Key Rotation & Model Settings
GEMINI_API_KEYS = []
for i in range(1, 6):
    _key = os.getenv(f"GEMINI_API_KEY_{i}", "").strip()
    if _key:
        GEMINI_API_KEYS.append(_key)

if not GEMINI_API_KEYS:
    _single_key = os.getenv("GEMINI_API_KEY", "").strip()
    if _single_key:
        GEMINI_API_KEYS.append(_single_key)

GEMINI_MODEL_NAME = os.getenv("GEMINI_MODEL_NAME", "gemini-3.5-flash").strip()


FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024

CACHE_BACKEND = os.getenv("DJANGO_CACHE_BACKEND", "locmem").strip().lower()
CACHE_DEFAULT_TIMEOUT = int(os.getenv("DJANGO_CACHE_DEFAULT_TIMEOUT", "120"))

if CACHE_BACKEND == "redis":
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": os.getenv("DJANGO_REDIS_URL", "redis://127.0.0.1:6379/1"),
            "TIMEOUT": CACHE_DEFAULT_TIMEOUT,
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "sia-edu-local-cache",
            "TIMEOUT": CACHE_DEFAULT_TIMEOUT,
        }
    }
