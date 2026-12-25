import os
from pathlib import Path

SESSION_SECONDS = 7 * 24 * 60 * 60
BUYER_COOKIE = "stoffwende_buyer_session"
SUPPLIER_COOKIE = "stoffwende_session"
BAG_COOKIE = "stoffwende_bag"
PHOTO_BYTES = 3 * 1024 * 1024


def database_path():
    return Path(os.environ.get("STOFFWENDE_DB", "stoffwende.sqlite3"))
