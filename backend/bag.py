import hashlib
import secrets
from contextlib import closing
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .database import connect


router = APIRouter(prefix="/api/bag", tags=["Buyer bag"])
BAG_COOKIE = "stoffwende_bag"


class BagSelection(BaseModel):
    fabric_id: int = Field(gt=0, le=9223372036854775807)
    quantity_metres: float = Field(gt=0, allow_inf_nan=False)
    fulfilment: Literal["pickup", "delivery"]


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


@router.post("/items")
def save_bag_item(item: BagSelection, request: Request, response: Response):
    token = request.cookies.get(BAG_COOKIE)
    new_token = None

    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        fabric = db.execute(
            "SELECT * FROM fabrics WHERE id = ?", (item.fabric_id,)
        ).fetchone()
        if fabric is None:
            raise HTTPException(404, "Fabric not found.")

        quantity = Decimal(str(item.quantity_metres))
        minimum = Decimal(str(fabric["minimum_order_metres"]))
        stock = Decimal(str(fabric["available_metres"]))

        if quantity < minimum or quantity > stock:
            raise HTTPException(422, f"Choose between {minimum} and {stock} metres.")
        extra = quantity - minimum
        if extra != extra.to_integral_value():
            raise HTTPException(422, "Increase the minimum order in steps of 1 metre.")

        if item.fulfilment == "pickup" and not fabric["pickup"]:
            raise HTTPException(422, "Pickup is unavailable for this fabric.")
        if item.fulfilment == "delivery":
            threshold = fabric["delivery_from_metres"]
            if threshold is None:
                raise HTTPException(422, "Delivery is unavailable for this fabric.")
            if quantity < Decimal(str(threshold)):
                raise HTTPException(422, f"Delivery starts at {threshold} metres.")

        bag = None
        if token:
            bag = db.execute(
                "SELECT id FROM buyer_bags WHERE token_hash = ?", (token_hash(token),)
            ).fetchone()

        if bag is None:
            new_token = secrets.token_urlsafe(32)
            bag_id = db.execute(
                "INSERT INTO buyer_bags (token_hash) VALUES (?)",
                (token_hash(new_token),),
            ).lastrowid
        else:
            bag_id = bag["id"]

        other_line = db.execute(
            """
            SELECT quantity_metres FROM buyer_bag_items
            WHERE bag_id = ? AND fabric_id = ? AND fulfilment <> ?
            """,
            (bag_id, item.fabric_id, item.fulfilment),
        ).fetchone()
        if other_line and quantity + Decimal(str(other_line["quantity_metres"])) > stock:
            raise HTTPException(422, "Your combined pickup and delivery quantity exceeds stock.")

        db.execute(
            """
            INSERT INTO buyer_bag_items (bag_id, fabric_id, quantity_metres, fulfilment)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (bag_id, fabric_id, fulfilment)
            DO UPDATE SET quantity_metres = excluded.quantity_metres
            """,
            (bag_id, item.fabric_id, item.quantity_metres, item.fulfilment),
        )

    if new_token:
        response.set_cookie(
            key=BAG_COOKIE, value=new_token, httponly=True,
            secure=True, samesite="lax", path="/api/bag",
        )

    subtotal = quantity * fabric["price_cents_per_metre"]
    return {
        "fabric_id": item.fabric_id,
        "name": fabric["name"],
        "quantity_metres": item.quantity_metres,
        "fulfilment": item.fulfilment,
        "subtotal_cents": int(subtotal.to_integral_value(rounding=ROUND_HALF_UP)),
    }
@router.get("")
def read_bag(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    token = request.cookies.get(BAG_COOKIE)
    if not token:
        return {"items": [], "subtotal_cents": 0}

    with closing(connect()) as db:
        rows = db.execute(
            """
            SELECT i.id AS line_id, i.fabric_id, i.quantity_metres, i.fulfilment,
                   f.name, f.price_cents_per_metre, f.supplier_id,
                   f.minimum_order_metres, f.available_metres,
                   f.pickup, f.delivery_from_metres,
                   s.name AS supplier, s.city
            FROM buyer_bags AS b
            JOIN buyer_bag_items AS i ON i.bag_id = b.id
            JOIN fabrics AS f ON f.id = i.fabric_id
            JOIN suppliers AS s ON s.id = f.supplier_id
            WHERE b.token_hash = ?
            ORDER BY i.id
            """,
            (token_hash(token),),
        ).fetchall()

    items = []
    for row in rows:
        item = dict(row)
        quantity = Decimal(str(item["quantity_metres"]))
        subtotal = quantity * item["price_cents_per_metre"]
        item["subtotal_cents"] = int(subtotal.to_integral_value(rounding=ROUND_HALF_UP))
        items.append(item)

    return {
        "items": items,
        "subtotal_cents": sum(item["subtotal_cents"] for item in items),
    }