import base64
import os
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from backend.demo_start import prepare_demo
from backend.main import app


class SupplierMarketplaceTest(unittest.TestCase):
    def setUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.directory / "catalogue.sqlite3"
        self.enterContext(patch.dict(os.environ, STOFFWENDE_DB=str(self.path)))
        prepare_demo()
        self.seller = self.client()
        self.buyer = self.client()
        self.register_supplier(self.seller, "weavers")

    def client(self):
        return self.enterContext(TestClient(app, base_url="https://testserver"))

    def register_supplier(self, client, name):
        client.post(
            "/api/suppliers/register",
            json={
                "company": name,
                "city": "Passau",
                "email": f"{name}@example.com",
                "password": "test-password-123",
            },
        ).raise_for_status()

    def details(self, name, fee):
        return dict(
            name=name,
            fabric_type="Cotton",
            colour="Blue",
            composition="Cotton",
            price_cents_per_metre=500,
            available_metres=8,
            minimum_order_metres=1,
            width_cm=140,
            pickup=True,
            delivery_from_metres=1,
            region="Bavaria",
            description="Handwoven fine cotton",
            delivery_fee_cents=fee,
        )

    def publish(self, seller, name, fee, **extra):
        response = seller.post(
            "/api/fabrics", json={**self.details(name, fee), **extra}
        )
        response.raise_for_status()
        return response.json()["id"]

    def test_delivery_charged_once_per_supplier_and_snapshotted(self):
        other = self.client()
        self.register_supplier(other, "linen")
        for client, name, fee, method in [
            (self.seller, "Akwete", 425, "delivery"),
            (self.seller, "Indigo", 650, "delivery"),
            (self.seller, "Sample", 1200, "pickup"),
            (other, "Linen", 200, "delivery"),
        ]:
            fabric_id = self.publish(client, name, fee)
            self.buyer.post(
                "/api/bag/items",
                json=dict(fabric_id=fabric_id, quantity_metres=1, fulfilment=method),
            ).raise_for_status()
        self.assertEqual(self.buyer.get("/api/bag").json()["shipping_cents"], 850)
        self.assertEqual(self.buyer.post("/api/bag/checkout").status_code, 401)
        self.assertEqual(
            self.buyer.get(f"/api/fabrics/{fabric_id}").json()["available_metres"], 8
        )
        self.buyer.post(
            "/api/bag/buyers/register",
            json={"email": "buyer@example.com", "password": "test-password-123"},
        ).raise_for_status()
        self.assertEqual(
            self.buyer.post("/api/bag/checkout").json()["total_cents"], 2850
        )
        self.assertEqual(
            self.buyer.get("/api/buyers/orders").json()[0]["shipping_cents"], 850
        )
        for client, total in [(self.seller, 2150), (other, 700)]:
            self.assertEqual(
                client.get("/api/suppliers/orders").json()[0]["total_cents"], total
            )

    def test_workspace_migration_preserves_listing_photo_and_independent_sessions(self):
        image = BytesIO()
        Image.new("RGB", (4, 3), "blue").save(image, format="PNG")
        bad = self.seller.post(
            "/api/fabrics", json={**self.details("Bad image", 100), "photo": "bm9wZQ=="}
        )
        self.assertEqual(bad.status_code, 422)
        fabric_id = self.publish(
            self.seller,
            "Akwete",
            100,
            photo=base64.b64encode(image.getvalue()).decode(),
        )
        self.seller.post(
            "/api/bag/buyers/register",
            json={"email": "buyer@example.com", "password": "test-password-123"},
        ).raise_for_status()
        workspace = self.directory / "workspace" / "catalogue.sqlite3"
        with patch.dict(
            os.environ,
            STOFFWENDE_DB=str(workspace),
            STOFFWENDE_LEGACY_DB=str(self.path),
        ):
            prepare_demo()
            self.assertEqual(self.seller.get("/api/buyers/me").status_code, 200)
            (listing,) = self.seller.get("/api/suppliers/fabrics").json()
            self.assertEqual(
                (listing["region"], listing["description"], listing["has_photo"]),
                ("Bavaria", "Handwoven fine cotton", True),
            )
            photo = self.buyer.get(f"/api/fabrics/{fabric_id}/photo")
            self.assertEqual(Image.open(BytesIO(photo.content)).size, (4, 3))
            self.publish(self.seller, "Workspace only", 0)
            prepare_demo()
            self.assertEqual(len(self.seller.get("/api/suppliers/fabrics").json()), 2)
            self.seller.post("/api/suppliers/logout").raise_for_status()
            self.assertEqual(self.seller.get("/api/suppliers/fabrics").status_code, 401)
            self.assertEqual(self.seller.get("/api/buyers/me").status_code, 200)
            self.seller.post(
                "/api/suppliers/login",
                json={"email": "weavers@example.com", "password": "test-password-123"},
            ).raise_for_status()
            self.assertEqual(len(self.seller.get("/api/suppliers/fabrics").json()), 2)
            self.seller.post("/api/buyers/logout").raise_for_status()
            self.assertEqual(self.seller.get("/api/buyers/me").status_code, 401)
            self.assertEqual(self.seller.get("/api/suppliers/me").status_code, 200)

    def test_only_owner_can_manage_listing_and_paused_checkout_preserves_bag(self):
        fabric_id = self.publish(self.seller, "Akwete", 100)
        url = f"/api/suppliers/fabrics/{fabric_id}"
        buyer = self.buyer
        buyer.post("/api/bag/buyers/register", json={"email": "buyer@example.com",
                   "password": "test-password-123"}).raise_for_status()
        buyer.post("/api/bag/items", json={"fabric_id": fabric_id, "quantity_metres": 1,
                                          "fulfilment": "pickup"}).raise_for_status()
        other = self.client()
        self.register_supplier(other, "another")
        edit = dict(self.details("Akwete updated", 300), revision=1)
        pause = {"status": "paused", "revision": 1}
        self.assertEqual(buyer.put(url, json=edit).status_code, 401)
        self.assertEqual(other.put(url, json=edit).status_code, 404)
        self.assertEqual(other.patch(url + "/status", json=pause).status_code, 404)
        self.seller.put(url, json=edit).raise_for_status()
        self.assertEqual(self.seller.patch(url + "/status", json=pause).status_code, 409)
        self.seller.patch(url + "/status", json={**pause, "revision": 2}).raise_for_status()
        self.assertEqual(buyer.get("/api/fabrics", params={"q":"Akwete"}).json(), [])
        self.assertEqual(buyer.post("/api/bag/checkout").status_code, 409)
        self.assertEqual(len(buyer.get("/api/bag").json()["items"]), 1)
        self.seller.patch(url + "/status", json={"status":"published", "revision":3}).raise_for_status()
        buyer.post("/api/bag/checkout").raise_for_status()
        self.assertEqual(self.seller.put(url, json={**edit, "revision":4}).status_code, 409)
        self.assertEqual(buyer.get(f"/api/fabrics/{fabric_id}").json()["available_metres"], 7)

        sold_out = {**edit, "revision": 5, "available_metres": 0}
        self.seller.put(url, json=sold_out).raise_for_status()
        self.assertEqual(buyer.get("/api/fabrics", params={"q": "Akwete"}).json(), [])
        listing, = self.seller.get("/api/suppliers/fabrics").json()
        self.assertEqual(listing["available_metres"], 0)
        self.seller.put(url, json={**edit, "revision": listing["revision"]}).raise_for_status()
        self.assertEqual(len(buyer.get("/api/fabrics", params={"q": "Akwete"}).json()), 1)

    def test_public_profile_exposes_only_business_fields_and_survives_login(self):
        owner = self.client()
        credentials = {"email": "weaver-profile@example.com", "password": "test-password-123"}
        fields = {"company": "Akwete Weavers", "city": "Passau", "bio": "Handwoven cotton",
                  "inquiry_email": "info@example.com", "website": "https://example.com/", "phone": "+49 123"}
        account = owner.post("/api/suppliers/register", json={**credentials, **fields}).json()
        url = f"/api/suppliers/{account['supplier_id']}/profile"
        original = self.buyer.get(url).json()
        self.assertEqual(original["inquiryEmail"], fields["inquiry_email"])
        self.assertNotIn(credentials["email"], str(original))
        self.assertEqual(original["bio"], fields["bio"])
        changes = {**fields, "company": "Akwete Studio", "inquiry_email": None, "revision": 0}
        self.assertEqual(self.buyer.put("/api/suppliers/me/profile", json=changes).status_code, 401)
        self.seller.put("/api/suppliers/me/profile", json=changes).raise_for_status()
        self.assertEqual(self.buyer.get(url).json(), original)
        owner.put("/api/suppliers/me/profile", json=changes).raise_for_status()
        self.assertEqual(owner.put("/api/suppliers/me/profile", json=changes).status_code, 409)
        self.assertEqual(owner.put("/api/suppliers/me/profile", json={**changes, "website": "file:///tmp/x"}).status_code, 422)
        self.assertEqual(owner.put("/api/suppliers/me/picture", json={"photo":"bm9wZQ=="}).status_code, 422)
        owner.post("/api/suppliers/logout").raise_for_status()
        owner.post("/api/suppliers/login", json=credentials).raise_for_status()
        self.assertEqual(owner.get("/api/suppliers/me").json()["company"], changes["company"])
        self.assertEqual(self.buyer.get(url).json()["inquiryEmail"], "")
        self.assertEqual(self.buyer.get("/api/suppliers/99999/profile").status_code, 404)
