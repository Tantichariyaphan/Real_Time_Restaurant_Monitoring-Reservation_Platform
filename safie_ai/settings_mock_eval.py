"""Settings for Mock Safie tests and evaluation runs ONLY.

Uses a separate SQLite database so tests and end-to-end evaluation never touch the
production MySQL data or real camera settings.

    python manage.py test booking --settings=safie_ai.settings_mock_eval
    set DJANGO_SETTINGS_MODULE=safie_ai.settings_mock_eval   (for the e2e script)
"""

import os

from .settings import *  # noqa: F401,F403
from .settings import BASE_DIR

DEBUG = True
MOCK_SAFIE_ENABLED = True

_db_path = os.environ.get('MOCK_EVAL_DB_PATH') or str(BASE_DIR / 'evaluation' / 'mock_safie' / 'mock_eval.sqlite3')

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': _db_path,
        'TEST': {'NAME': ':memory:'},
    }
}

# The booking migrations in the repo lag behind models.py (e.g. Restaurant.deleted_at is
# not in any migration; the MySQL schema was created separately). For this throwaway
# SQLite database, build tables straight from the current models instead.
MIGRATION_MODULES = {'booking': None}

CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
