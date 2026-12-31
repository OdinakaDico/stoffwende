import os
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.database import HERE, connect, initialize
from backend.demo_start import prepare_demo
from backend.main import app


class MigrationAndBagTest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, STOFFWENDE_DB=str(Path(directory) / "test.db")))

    def test_existing_database_survives_startup_and_restart(self):
        with closing(connect()) as db, db:
            db.executescript((HERE / "migrations/001_initial.sql").read_text())
            db.executescript((HERE / "demo.sql").read_text())
            db.execute("INSERT INTO supplier_accounts VALUES (1, 'supplier@example.com', 'test-hash')")
            db.execute("INSERT INTO buyer_bags VALUES (1, 'test-token-hash')")
            db.execute("INSERT INTO buyer_bag_items VALUES (1, 1, 2, 6, 'pickup')")
        prepare_demo()
        prepare_demo()
        with closing(connect()) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM schema_migrations").fetchone()[0], 7)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM fabrics").fetchone()[0], 3)
            self.assertEqual(db.execute("SELECT email FROM supplier_accounts").fetchone()[0], 'supplier@example.com')
            self.assertEqual(db.execute("SELECT quantity_metres FROM buyer_bag_items").fetchone()[0], 6)

    def test_failed_upgrade_rolls_back(self):
        initialize()
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        migrations = directory / "migrations"
        migrations.mkdir()
        (migrations / "001_initial.sql").write_text((HERE / "migrations/001_initial.sql").read_text())
        (migrations / "002_orders.sql").write_text((HERE / "migrations/002_orders.sql").read_text())
        (migrations / "003_buyer_accounts.sql").write_text((HERE / "migrations/003_buyer_accounts.sql").read_text())
        (migrations / "004_order_fulfilment.sql").write_text((HERE / "migrations/004_order_fulfilment.sql").read_text())
        (migrations / "005_listing_details.sql").write_text((HERE / "migrations/005_listing_details.sql").read_text())
        (migrations / "006_listing_management.sql").write_text((HERE / "migrations/006_listing_management.sql").read_text())
        (migrations / "007_supplier_profiles.sql").write_text((HERE / "migrations/007_supplier_profiles.sql").read_text())
        (migrations / "008_test.sql").write_text("CREATE TABLE example(id INTEGER); INVALID SQL;")
        import sqlite3
        with patch("backend.database.HERE", directory), self.assertRaises(sqlite3.OperationalError):
            initialize()
        with closing(connect()) as db:
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='example'").fetchone())
            self.assertEqual(db.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0], 7)

    def test_update_remove_and_ownership(self):
        prepare_demo()
        client = self.enterContext(TestClient(app, base_url="https://testserver"))
        other = self.enterContext(TestClient(app, base_url="https://testserver"))
        edit = {"quantity_metres": 6, "fulfilment": "pickup"}
        self.assertEqual(client.post("/api/bag/items", json={"fabric_id": 2, **edit}).status_code, 200)
        line_id = client.get("/api/bag").json()["items"][0]["line_id"]
        url = f"/api/bag/items/{line_id}"
        self.assertEqual(other.put(url, json=edit).status_code, 404)
        self.assertEqual(other.delete(url).status_code, 404)
        self.assertEqual(client.put(url, json={**edit, "quantity_metres": 40}).status_code, 422)
        self.assertEqual(client.put(url, json={**edit, "quantity_metres": 7}).status_code, 204)
        self.assertEqual(client.get("/api/bag").json()["subtotal_cents"], 3360)
        self.assertEqual(client.delete(url).status_code, 204)
        self.assertEqual(client.get("/api/bag").json(), {"items": [], "subtotal_cents": 0, "shipping_cents": 0, "total_cents": 0})

    def test_checkout_confirms_once_and_preserves_order_lines(self):
        prepare_demo()
        client = self.enterContext(TestClient(app, base_url="https://testserver"))
        client.post("/api/bag/buyers/register", json={"email": "buyer@example.com", "password": "test-checkout"}).raise_for_status()
        selection = {"fabric_id": 2, "quantity_metres": 5, "fulfilment": "pickup"}
        self.assertEqual(client.post("/api/bag/items", json=selection).status_code, 200)
        result = client.post("/api/bag/checkout")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result.json()["total_cents"], 2400)
        self.assertEqual(client.get("/api/bag").json()["items"], [])
        self.assertEqual(client.post("/api/bag/checkout").status_code, 409)
        self.assertEqual(client.get("/api/fabrics/2").json()["available_metres"], 27)
        with closing(connect()) as db:
            order = db.execute("SELECT reference, total_cents FROM orders").fetchall()
            self.assertEqual([tuple(row) for row in order], [(result.json()["reference"], 2400)])
            line = db.execute("SELECT fabric_id, quantity_metres, subtotal_cents FROM order_items").fetchone()
            self.assertEqual(tuple(line), (2, 5, 2400))

    def test_stock_change_rolls_back_whole_checkout(self):
        prepare_demo()
        client = self.enterContext(TestClient(app, base_url="https://testserver"))
        client.post("/api/bag/buyers/register", json={"email": "buyer@example.com", "password": "test-checkout"}).raise_for_status()
        for fabric_id in (1, 2):
            selection = {"fabric_id": fabric_id, "quantity_metres": 5, "fulfilment": "pickup"}
            self.assertEqual(client.post("/api/bag/items", json=selection).status_code, 200)
        with closing(connect()) as db, db:
            db.execute("UPDATE fabrics SET available_metres = 4 WHERE id = 2")
        self.assertEqual(client.post("/api/bag/checkout").status_code, 422)
        self.assertEqual(len(client.get("/api/bag").json()["items"]), 2)
        self.assertEqual(client.get("/api/fabrics/1").json()["available_metres"], 84)
        with closing(connect()) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM order_items").fetchone()[0], 0)
