import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.database import seed_demo
from backend.main import app


class CatalogueTest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, STOFFWENDE_DB=str(Path(directory) / "test.sqlite3")))
        self.client = self.enterContext(TestClient(app))
        seed_demo()

    def test_combined_filters(self):
        result = self.client.get("/api/fabrics", params={
            "q": "cotton", "max_price_cents": 320, "max_minimum_metres": 3,
            "fabric_type": ["Denim", "Cotton"], "fulfilment": "delivery", "sort": "price_asc"})
        self.assertEqual(result.status_code, 200)
        self.assertEqual([item["id"] for item in result.json()], [3, 1])

    def test_detail(self):
        self.assertEqual(self.client.get("/api/fabrics/2").json()["city"], "Augsburg")
        self.assertEqual(self.client.get("/api/fabrics/999").status_code, 404)

    def test_invalid_price(self):
        self.assertEqual(self.client.get("/api/fabrics?max_price_cents=-1").status_code, 422)

    def test_seed_preserves_existing_data(self):
        with self.assertRaises(SystemExit):
            seed_demo()
        self.assertEqual(len(self.client.get("/api/fabrics").json()), 3)
