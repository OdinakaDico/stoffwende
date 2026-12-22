from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import column, select, table, update

from .accounts import get_current_supplier
from .buyers import current_buyer
from .database import engine

router = APIRouter(tags=["Orders"])
orders = table("orders", column("id"), column("buyer_bag_id"), column("reference"), column("created_at"))
items = table("order_items", column("id"), column("order_id"), column("supplier_id"),
              column("fabric_name"), column("quantity_metres"), column("fulfilment"),
              column("subtotal_cents"), column("status"))


def order_history(db, scope):
    statement = (
        select(orders.c.reference, orders.c.created_at, items.c.id, items.c.fabric_name,
               items.c.quantity_metres, items.c.fulfilment, items.c.subtotal_cents, items.c.status)
        .select_from(orders.join(items, orders.c.id == items.c.order_id))
        .where(scope)
        .order_by(orders.c.created_at.desc(), orders.c.id.desc(), items.c.id)
    )
    history = {}
    for row in db.execute(statement).mappings():
        reference = row["reference"]
        if reference not in history:
            history[reference] = {
                "reference": reference,
                "created_at": row["created_at"].replace(" ", "T") + "Z",
                "total_cents": 0,
                "items": [],
            }
        order = history[reference]
        order["total_cents"] += row["subtotal_cents"]
        order["items"].append({
            "line_id": row["id"], "name": row["fabric_name"],
            "quantity_metres": row["quantity_metres"], "fulfilment": row["fulfilment"],
            "subtotal_cents": row["subtotal_cents"], "status": row["status"],
        })
    return list(history.values())


@router.get("/api/buyers/orders")
def buyer_orders(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        buyer = current_buyer(db, request)
        return order_history(db, orders.c.buyer_bag_id == buyer["bag_id"])


@router.get("/api/suppliers/orders")
def supplier_orders(response: Response, supplier: dict = Depends(get_current_supplier)):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        return order_history(db, items.c.supplier_id == supplier["supplier_id"])


class FulfilmentUpdate(BaseModel):
    status: Literal["ready_for_pickup", "dispatched"]


@router.patch("/api/suppliers/order-items/{line_id}", status_code=204)
def update_fulfilment(line_id: int, details: FulfilmentUpdate, supplier: dict = Depends(get_current_supplier)):
    scope = (items.c.id == line_id) & (items.c.supplier_id == supplier["supplier_id"])
    method = "pickup" if details.status == "ready_for_pickup" else "delivery"
    with engine.begin() as db:
        result = db.execute(update(items).where(scope, items.c.fulfilment == method).values(status=details.status))
        if not result.rowcount:
            if db.scalar(select(items.c.id).where(scope)) is None:
                raise HTTPException(404, "Order item not found.")
            raise HTTPException(422, "This update does not match the fulfilment method.")
    return Response(status_code=204)
