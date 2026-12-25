"""Adopt the legacy Codespaces volume before opening the workspace database."""

import os
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import NamedTemporaryFile

from .config import database_path


def prepare_storage():
    target = database_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    source = os.environ.get("STOFFWENDE_LEGACY_DB")
    if target.exists() or not source or not Path(source).is_file():
        return
    with NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        temporary = Path(tmp.name)
    try:
        with closing(
            sqlite3.connect(Path(source).resolve().as_uri() + "?mode=ro", uri=True)
        ) as old:
            with closing(sqlite3.connect(temporary)) as new:
                old.backup(new)
        # Publish only a complete copy; a parallel startup may have finished first.
        try:
            os.link(temporary, target)
        except FileExistsError:
            pass
    finally:
        temporary.unlink(missing_ok=True)
