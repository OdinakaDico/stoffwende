import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.database import engine
from backend.demo_start import prepare_demo
from backend.main import app


class BuyerShoppingTest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, STOFFWENDE_DB=str(Path(directory) / "shop.db")))
        prepare_demo()
        self.client = self.enterContext(TestClient(app, base_url="https://testserver"))
        self.credentials = {"email": "buyer@example.com", "password": "test-buyer-1234"}

    def add(self, fabric, metres):
        response = self.client.post("/api/bag/items", json={
            "fabric_id": fabric, "quantity_metres": metres, "fulfilment": "pickup"
        })
        self.assertEqual(response.status_code, 200)

    def test_guest_bag_survives_registration_and_login(self):
        self.add(2, 5)
        self.assertEqual(self.client.post("/api/bag/buyers/register", json=self.credentials).status_code, 201)
        self.assertEqual(self.client.get("/api/bag").json()["subtotal_cents"], 2400)
        self.assertEqual(self.client.get("/api/buyers/me").json()["email"], self.credentials["email"])
        self.assertEqual(self.client.post("/api/buyers/logout").status_code, 204)
        self.assertEqual(self.client.get("/api/bag").json()["items"], [])
        self.add(2, 6)
        self.add(3, 2)
        self.assertEqual(self.client.post("/api/bag/buyers/register", json=self.credentials).status_code, 409)
        wrong = {**self.credentials, "password": "incorrect"}
        self.assertEqual(self.client.post("/api/bag/buyers/login", json=wrong).status_code, 401)
        self.assertEqual(self.client.post("/api/bag/buyers/login", json=self.credentials).status_code, 200)
        items = self.client.get("/api/bag").json()["items"]
        self.assertEqual({i["fabric_id"]: i["quantity_metres"] for i in items}, {2: 6, 3: 2})
        self.assertEqual(len(items), 2)

    def test_bookmarks_are_private_and_persist_across_sessions(self):
        url = "/api/buyers/bookmarks"
        self.assertEqual(self.client.get(url).status_code, 401)
        self.client.post("/api/bag/buyers/register", json=self.credentials).raise_for_status()
        for _ in range(2):
            self.assertEqual(self.client.put(url + "/2").status_code, 204)
        self.assertEqual(self.client.put(url + "/999").status_code, 404)
        self.client.post("/api/buyers/logout").raise_for_status()
        other = {**self.credentials, "email": "other@example.com"}
        self.client.post("/api/bag/buyers/register", json=other).raise_for_status()
        self.assertEqual(self.client.get(url).json(), [])
        self.client.post("/api/buyers/logout").raise_for_status()
        self.client.post("/api/bag/buyers/login", json=self.credentials).raise_for_status()
        self.assertEqual(self.client.get(url).json(), [2])
        self.assertEqual(self.client.delete(url + "/2").status_code, 204)
        self.assertEqual(self.client.get(url).json(), [])

    def test_order_history_is_private_and_retains_checkout_snapshots(self):
        history = "/api/buyers/orders"
        self.assertEqual(self.client.get(history).status_code, 401)
        self.add(2, 5)
        self.assertEqual(self.client.post("/api/bag/checkout").status_code, 401)
        self.assertEqual(self.client.get("/api/bag").json()["total_cents"], 2400)
        self.client.post("/api/bag/buyers/register", json=self.credentials).raise_for_status()
        self.assertEqual(self.client.get(history).json(), [])
        self.add(2, 5)
        self.client.post("/api/bag/items", json={
            "fabric_id": 3, "quantity_metres": 2, "fulfilment": "delivery"
        }).raise_for_status()
        first = self.client.post("/api/bag/checkout").json()
        self.assertTrue(first["in_buyer_history"])
        self.add(1, 3)
        second = self.client.post("/api/bag/checkout").json()
        with engine.begin() as db:
            db.exec_driver_sql("UPDATE fabrics SET name = 'Renamed', price_cents_per_metre = 100 WHERE id = 2")
        self.client.post("/api/buyers/logout").raise_for_status()
        self.assertEqual(self.client.get(history).status_code, 401)
        other = {**self.credentials, "email": "second@example.com"}
        self.client.post("/api/bag/buyers/register", json=other).raise_for_status()
        self.assertEqual(self.client.get(history).json(), [])
        self.client.post("/api/buyers/logout").raise_for_status()
        self.client.post("/api/bag/buyers/login", json=self.credentials).raise_for_status()
        response = self.client.get(history)
        self.assertEqual(response.headers["cache-control"], "no-store")
        records = response.json()
        self.assertEqual([o["reference"] for o in records], [second["reference"], first["reference"]])
        self.assertEqual(records[1]["total_cents"], 2880)
        self.assertTrue(records[1]["created_at"].endswith("Z"))
        self.assertTrue(all(item["status"] == "confirmed" for item in records[1]["items"]))
        snapshots = [{k: v for k, v in item.items() if k not in ("line_id", "status")}
                     for item in records[1]["items"]]
        self.assertEqual(snapshots, [
            {"name": "Soft camel coating", "quantity_metres": 5, "fulfilment": "pickup", "subtotal_cents": 2400},
            {"name": "Sage cotton twill", "quantity_metres": 2, "fulfilment": "delivery", "subtotal_cents": 480},
        ])

    def test_supplier_fulfilment_is_scoped_to_own_order_lines(self):
        from backend.accounts import password_hasher

        password = "test-supplier-1234"
        with engine.begin() as db:
            for supplier_id in (2, 3):
                db.exec_driver_sql("INSERT INTO supplier_accounts VALUES (?, ?, ?)", (
                    supplier_id, f"s{supplier_id}@example.com", password_hasher.hash(password),
                ))
        self.client.post("/api/bag/buyers/register", json=self.credentials).raise_for_status()
        self.add(2, 5)
        self.client.post("/api/bag/items", json={
            "fabric_id": 3, "quantity_metres": 2, "fulfilment": "delivery",
        }).raise_for_status()
        confirmation = self.client.post("/api/bag/checkout").json()
        endpoint = "/api/suppliers/orders"
        self.assertEqual(self.client.get(endpoint).status_code, 401)
        clients = {}
        for supplier_id in (2, 3):
            client = self.enterContext(TestClient(app, base_url="https://testserver"))
            client.post("/api/suppliers/login", json={
                "email": f"s{supplier_id}@example.com", "password": password,
            }).raise_for_status()
            clients[supplier_id] = client
        pickup, delivery = [clients[s].get(endpoint).json()[0] for s in (2, 3)]
        self.assertEqual([pickup["reference"], delivery["reference"]], [confirmation["reference"]] * 2)
        self.assertEqual([pickup["total_cents"], delivery["total_cents"]], [2400, 480])
        self.assertEqual([len(pickup["items"]), len(delivery["items"])], [1, 1])
        pickup_url = f"/api/suppliers/order-items/{pickup['items'][0]['line_id']}"
        delivery_url = f"/api/suppliers/order-items/{delivery['items'][0]['line_id']}"
        ready = {"status": "ready_for_pickup"}
        sent = {"status": "dispatched"}
        self.assertEqual(self.client.patch(pickup_url, json=ready).status_code, 401)
        self.assertEqual(clients[3].patch(pickup_url, json=ready).status_code, 404)
        self.assertEqual(clients[2].patch(pickup_url, json=sent).status_code, 422)
        for _ in range(2):
            self.assertEqual(clients[2].patch(pickup_url, json=ready).status_code, 204)
        before = self.client.get("/api/buyers/orders").json()[0]
        self.assertEqual([i["status"] for i in before["items"]], ["ready_for_pickup", "confirmed"])
        self.assertEqual(clients[3].patch(delivery_url, json=sent).status_code, 204)
        after = self.client.get("/api/buyers/orders").json()[0]
        self.assertEqual([i["status"] for i in after["items"]], ["ready_for_pickup", "dispatched"])
        self.assertEqual(after["total_cents"], confirmation["total_cents"])
