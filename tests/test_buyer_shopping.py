import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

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
