"""Initialize the development catalogue once per database."""
import sqlite3
from contextlib import closing

from .database import HERE, connect, initialize


def prepare_demo():
    initialize()
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS demo_setup (version INTEGER PRIMARY KEY)")
        if db.execute("SELECT 1 FROM demo_setup WHERE version = 1").fetchone():
            return
        occupied = db.execute("SELECT EXISTS(SELECT 1 FROM suppliers) OR EXISTS(SELECT 1 FROM fabrics)").fetchone()[0]
        if not occupied:
            # Both inserts and the marker must commit together.
            statement = ""
            for line in (HERE / "demo.sql").read_text().splitlines(keepends=True):
                statement += line
                if sqlite3.complete_statement(statement):
                    db.execute(statement)
                    statement = ""
        db.execute("INSERT INTO demo_setup VALUES (1)")


if __name__ == "__main__":
    prepare_demo()
