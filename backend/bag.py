import time
import secrets
from contextlib import closing
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .buyers import BAG_COOKIE, SESSION_COOKIE, digest
from .database import connect


router = APIRouter(prefix="/api/bag", tags=["Buyer bag"])



class BagEdit(BaseModel):
    quantity_metres: float = Field(gt=0, allow_inf_nan=False)
    fulfilment: Literal["pickup", "delivery"]


class BagSelection(BagEdit):
    fabric_id: int = Field(gt=0, le=9223372036854775807)


def current_bag_id(db, request):
    session = request.cookies.get(SESSION_COOKIE)
    if session:
        row = db.execute("""
            SELECT b.bag_id FROM buyers b JOIN buyer_sessions s ON s.buyer_id = b.id
            WHERE s.token_hash = ? AND s.expires_at > ?
        """, (digest(session), int(time.time()))).fetchone()
        if row:
            return row[0]
    guest = request.cookies.get(BAG_COOKIE)
    if guest:
        row = db.execute("SELECT id FROM buyer_bags WHERE token_hash = ?", (digest(guest),)).fetchone()
        if row:
            return row[0]
    return None


def validate_selection(item, fabric):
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
    return quantity


@router.post("/items")
def save_bag_item(item: BagSelection, request: Request, response: Response):
    new_token = None

    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        fabric = db.execute(
            "SELECT * FROM fabrics WHERE id = ?", (item.fabric_id,)
        ).fetchone()
        if fabric is None:
            raise HTTPException(404, "Fabric not found.")

        quantity = validate_selection(item, fabric)
        stock = Decimal(str(fabric["available_metres"]))

        bag_id = current_bag_id(db, request)
        if bag_id is None:
            new_token = secrets.token_urlsafe(32)
            bag_id = db.execute(
                "INSERT INTO buyer_bags (token_hash) VALUES (?)",
                (digest(new_token),),
            ).lastrowid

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


def owned_line(db, line_id, request):
    line = db.execute("SELECT * FROM buyer_bag_items WHERE id = ? AND bag_id = ?",
                      (str(line_id), current_bag_id(db, request))).fetchone()
    if line is None:
        raise HTTPException(404, "Bag item not found.")
    return line


@router.put("/items/{line_id}", status_code=204)
def update_item(line_id: int, item: BagEdit, request: Request):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        line = owned_line(db, line_id, request)
        fabric = db.execute("SELECT * FROM fabrics WHERE id = ?", (line["fabric_id"],)).fetchone()
        quantity = validate_selection(item, fabric)
        other = db.execute("""
            SELECT quantity_metres, fulfilment FROM buyer_bag_items
            WHERE bag_id = ? AND fabric_id = ? AND id <> ?
        """, (line["bag_id"], line["fabric_id"], line["id"])).fetchone()
        if other:
            if other["fulfilment"] == item.fulfilment:
                raise HTTPException(409, "That option already has a bag line. Update that line first.")
            if quantity + Decimal(str(other["quantity_metres"])) > Decimal(str(fabric["available_metres"])):
                raise HTTPException(422, "Your combined quantity exceeds stock.")
        db.execute("UPDATE buyer_bag_items SET quantity_metres = ?, fulfilment = ? WHERE id = ?",
                   (item.quantity_metres, item.fulfilment, line["id"]))
    return Response(status_code=204)


@router.delete("/items/{line_id}", status_code=204)
def remove_item(line_id: int, request: Request):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        line = owned_line(db, line_id, request)
        db.execute("DELETE FROM buyer_bag_items WHERE id = ?", (line["id"],))
    return Response(status_code=204)


@router.get("")
def read_bag(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"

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
            WHERE b.id = ?
            ORDER BY i.id
            """,
            (current_bag_id(db, request),),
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
@router.post("/checkout", status_code=201)
def checkout_bag(request: Request):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        bag_id = current_bag_id(db, request)
        if bag_id is None:
            raise HTTPException(409, "Your bag is empty.")

        lines = db.execute(
            """
            SELECT fabric_id, quantity_metres, fulfilment
            FROM buyer_bag_items
            WHERE bag_id = ?
            ORDER BY id
            """,
            (bag_id,),
        ).fetchall()
        if not lines:
            raise HTTPException(409, "Your bag is empty.")

        reference = f"SW-{secrets.token_hex(8).upper()}"
        order_id = db.execute(
            """
            INSERT INTO orders (reference, buyer_bag_id, total_cents)
            VALUES (?, ?, 0)
            """,
            (reference, bag_id),
        ).lastrowid

        total_cents = 0
        for line in lines:
            fabric = db.execute(
                "SELECT * FROM fabrics WHERE id = ?",
                (line["fabric_id"],),
            ).fetchone()
            if fabric is None:
                raise HTTPException(409, "A fabric in your bag is no longer available.")

            selection = BagEdit(
                quantity_metres=line["quantity_metres"],
                fulfilment=line["fulfilment"],
            )
            quantity = validate_selection(selection, fabric)
            subtotal_cents = int(
                (quantity * fabric["price_cents_per_metre"])
                .to_integral_value(rounding=ROUND_HALF_UP)
            )
            remaining = Decimal(str(fabric["available_metres"])) - quantity

            db.execute(
                """
                INSERT INTO order_items (
                    order_id, fabric_id, supplier_id, fabric_name, quantity_metres,
                    price_cents_per_metre, subtotal_cents, fulfilment
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    order_id, fabric["id"], fabric["supplier_id"], fabric["name"],
                    line["quantity_metres"], fabric["price_cents_per_metre"],
                    subtotal_cents, line["fulfilment"],
                ),
            )
            db.execute(
                "UPDATE fabrics SET available_metres = ? WHERE id = ?",
                (float(remaining), fabric["id"]),
            )
            total_cents += subtotal_cents

        db.execute(
            "UPDATE orders SET total_cents = ? WHERE id = ?",
            (total_cents, order_id),
        )
        db.execute("DELETE FROM buyer_bag_items WHERE bag_id = ?", (bag_id,))

        in_buyer_history = db.execute(
            "SELECT EXISTS(SELECT 1 FROM buyers WHERE bag_id = ?)", (bag_id,)
        ).fetchone()[0]
    return {"reference": reference, "total_cents": total_cents, "in_buyer_history": bool(in_buyer_history)}
