import os
import sqlite3
from contextlib import closing
from pathlib import Path

HERE = Path(__file__).parent


def connect():
    db = sqlite3.connect(os.getenv("STOFFWENDE_DB", "stoffwende.sqlite3"))
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize():
    with closing(connect()) as db:
        db.executescript((HERE / "schema.sql").read_text())


def seed_demo():
    initialize()
    with closing(connect()) as db:
        try:
            db.executescript("BEGIN IMMEDIATE;\n" + (HERE / "demo.sql").read_text() + "\nCOMMIT;")
        except sqlite3.IntegrityError:
            db.rollback()
            raise SystemExit("Demo IDs already in use. Existing records were preserved.")


if __name__ == "__main__":
    seed_demo()
