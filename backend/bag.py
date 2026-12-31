import secrets
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.sqlite import insert

from .auth import buyer_session, current_buyer, digest
from .config import BAG_COOKIE, SESSION_SECONDS
from .database import engine, write_transaction
from .models import BagItem, BuyerBag, Fabric, Order, OrderItem, Supplier

router = APIRouter(prefix="/api/bag", tags=["Buyer bag"])
lines = BagItem.__table__
fabrics = Fabric.__table__


class BagEdit(BaseModel):
    quantity_metres: float = Field(gt=0, allow_inf_nan=False)
    fulfilment: Literal["pickup", "delivery"]


class BagSelection(BagEdit):
    fabric_id: int = Field(gt=0, le=9223372036854775807)


def current_bag_id(db, request):
    buyer = buyer_session(db, request)
    if buyer:
        return buyer["bag_id"]
    token = request.cookies.get(BAG_COOKIE)
    if token:
        return db.scalar(
            select(BuyerBag.id).where(BuyerBag.token_hash == digest(token))
        )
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


def fabric_by_id(db, fabric_id):
    fabric = (
        db.execute(select(fabrics).where(Fabric.id == fabric_id))
        .mappings()
        .one_or_none()
    )
    if fabric is None:
        raise HTTPException(404, "Fabric not found.")
    if fabric["status"] == "paused":
        raise HTTPException(409, "This listing is paused. Remove it from your bag to continue.")
    return fabric


def cents(quantity, price):
    return int(
        (Decimal(str(quantity)) * price).to_integral_value(rounding=ROUND_HALF_UP)
    )


def validate_other_line(db, bag_id, fabric, item, condition):
    other = (
        db.execute(
            select(lines).where(
                BagItem.bag_id == bag_id, BagItem.fabric_id == fabric["id"], condition
            )
        )
        .mappings()
        .all()
    )
    for line in other:
        if line["fulfilment"] == item.fulfilment:
            raise HTTPException(
                409, "That option already has a bag line. Update that line first."
            )
    total = sum(
        (Decimal(str(line["quantity_metres"])) for line in other),
        Decimal(str(item.quantity_metres)),
    )
    if total > Decimal(str(fabric["available_metres"])):
        raise HTTPException(
            422, "Your combined pickup and delivery quantity exceeds stock."
        )


@router.post("/items")
def save_bag_item(item: BagSelection, request: Request, response: Response):
    with write_transaction() as db:
        fabric = fabric_by_id(db, item.fabric_id)
        validate_selection(item, fabric)
        bag_id = current_bag_id(db, request)
        if bag_id is None:
            token = secrets.token_urlsafe(32)
            bag_id = db.execute(
                insert(BuyerBag).values(token_hash=digest(token))
            ).lastrowid
            response.set_cookie(
                BAG_COOKIE,
                token,
                max_age=SESSION_SECONDS,
                path="/api/bag",
                httponly=True,
                secure=True,
                samesite="lax",
            )
        validate_other_line(
            db, bag_id, fabric, item, BagItem.fulfilment != item.fulfilment
        )
        db.execute(
            insert(lines)
            .values(bag_id=bag_id, **item.model_dump())
            .on_conflict_do_update(
                index_elements=["bag_id", "fabric_id", "fulfilment"],
                set_={"quantity_metres": item.quantity_metres},
            )
        )
    return {
        **item.model_dump(),
        "name": fabric["name"],
        "subtotal_cents": cents(item.quantity_metres, fabric["price_cents_per_metre"]),
    }


def owned_line(db, line_id, request):
    line = (
        db.execute(
            select(lines).where(
                BagItem.id == line_id, BagItem.bag_id == current_bag_id(db, request)
            )
        )
        .mappings()
        .one_or_none()
    )
    if line is None:
        raise HTTPException(404, "Bag item not found.")
    return line


@router.put("/items/{line_id}", status_code=204)
def update_item(line_id: int, item: BagEdit, request: Request):
    with write_transaction() as db:
        line = owned_line(db, line_id, request)
        fabric = fabric_by_id(db, line["fabric_id"])
        validate_selection(item, fabric)
        validate_other_line(db, line["bag_id"], fabric, item, BagItem.id != line_id)
        db.execute(
            update(lines).where(BagItem.id == line_id).values(**item.model_dump())
        )
    return Response(status_code=204)


@router.delete("/items/{line_id}", status_code=204)
def remove_item(line_id: int, request: Request):
    with write_transaction() as db:
        owned_line(db, line_id, request)
        db.execute(delete(lines).where(BagItem.id == line_id))
    return Response(status_code=204)


def quote_bag(db, bag_id):
    statement = (
        select(
            BagItem.id.label("line_id"),
            BagItem.fabric_id,
            BagItem.quantity_metres,
            BagItem.fulfilment,
            Fabric.name,
            Fabric.price_cents_per_metre,
            Fabric.supplier_id,
            Fabric.minimum_order_metres,
            Fabric.available_metres,
            Fabric.pickup,
            Fabric.delivery_from_metres,
            Fabric.delivery_fee_cents,
            Supplier.name.label("supplier"),
            Supplier.city,
        )
        .select_from(lines.join(fabrics).join(Supplier.__table__))
        .where(BagItem.bag_id == bag_id)
        .order_by(BagItem.id)
    )
    items = [dict(row) for row in db.execute(statement).mappings()]
    fees = {}
    for item in items:
        item["subtotal_cents"] = cents(
            item["quantity_metres"], item["price_cents_per_metre"]
        )
        item["shipping_cents"] = 0
        if item["fulfilment"] == "delivery":
            owner = item["supplier_id"]
            if (
                owner not in fees
                or item["delivery_fee_cents"] > fees[owner]["delivery_fee_cents"]
            ):
                fees[owner] = item
    for item in fees.values():
        item["shipping_cents"] = item["delivery_fee_cents"]
    subtotal = sum(i["subtotal_cents"] for i in items)
    shipping = sum(i["shipping_cents"] for i in items)
    return {
        "items": items,
        "subtotal_cents": subtotal,
        "shipping_cents": shipping,
        "total_cents": subtotal + shipping,
    }


@router.get("")
def read_bag(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        return quote_bag(db, current_bag_id(db, request))


@router.post("/checkout", status_code=201)
def checkout_bag(request: Request):
    with write_transaction() as db:
        bag_id = current_buyer(db, request)["bag_id"]
        quote = quote_bag(db, bag_id)
        if not quote["items"]:
            raise HTTPException(409, "Your bag is empty.")
        reference = f"SW-{secrets.token_hex(8).upper()}"
        order_id = db.execute(
            insert(Order).values(
                reference=reference,
                buyer_bag_id=bag_id,
                total_cents=quote["total_cents"],
            )
        ).lastrowid
        for line in quote["items"]:
            fabric = fabric_by_id(db, line["fabric_id"])
            quantity = validate_selection(BagEdit.model_validate(line), fabric)
            db.execute(
                insert(OrderItem).values(
                    order_id=order_id,
                    fabric_id=fabric["id"],
                    supplier_id=fabric["supplier_id"],
                    fabric_name=fabric["name"],
                    quantity_metres=float(quantity),
                    price_cents_per_metre=fabric["price_cents_per_metre"],
                    subtotal_cents=line["subtotal_cents"],
                    delivery_fee_cents=line["shipping_cents"],
                    fulfilment=line["fulfilment"],
                )
            )
            remaining = Decimal(str(fabric["available_metres"])) - quantity
            db.execute(
                update(fabrics)
                .where(Fabric.id == fabric["id"])
                .values(available_metres=float(remaining), revision=Fabric.revision + 1)
            )
        db.execute(delete(lines).where(BagItem.bag_id == bag_id))
    return {
        "reference": reference,
        "total_cents": quote["total_cents"],
        "in_buyer_history": True,
    }
