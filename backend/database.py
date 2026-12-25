from contextlib import contextmanager
from .config import database_path
from .storage import prepare_storage
import sqlite3
from contextlib import closing
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

HERE = Path(__file__).parent


def connect():
    db = sqlite3.connect(database_path())
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


# Reuse the configured SQLite path and foreign-key setup for each connection.
engine = create_engine("sqlite://", creator=connect, poolclass=NullPool)


@contextmanager
def write_transaction():
    with engine.begin() as db:
        db.exec_driver_sql("BEGIN IMMEDIATE")
        yield db


def initialize():
    prepare_storage()
    migrations = sorted((HERE / "migrations").glob("[0-9][0-9][0-9]_*.sql"))
    if not migrations:
        raise RuntimeError("Missing database migrations.")

    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                filename TEXT NOT NULL,
                applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        history = dict(db.execute("SELECT version, filename FROM schema_migrations"))
        for version, path in enumerate(migrations, start=1):
            if int(path.name[:3]) != version:
                raise RuntimeError(f"Unexpected migration sequence at {path.name}")
            if version in history:
                if history.pop(version) != path.name:
                    raise RuntimeError(f"Migration history differs at version {version}")
                continue
            statement = ""
            for char in path.read_text(encoding="utf-8"):
                statement += char
                if char == ";" and sqlite3.complete_statement(statement):
                    db.execute(statement)
                    statement = ""
            if statement.strip():
                raise RuntimeError(f"Incomplete SQL in {path.name}")
            db.execute("INSERT INTO schema_migrations(version, filename) VALUES (?, ?)",
                       (version, path.name))
        if history:
            raise RuntimeError("Database contains newer migrations.")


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
