import hashlib
import secrets
import time

from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, SecretStr
from sqlalchemy import column, delete, select, table, update
from sqlalchemy.dialects.sqlite import insert

from .accounts import SESSION_SECONDS, password_hasher
from .catalogue import fabrics
from .database import engine

router = APIRouter(tags=["Buyers"])
SESSION_COOKIE = "stoffwende_buyer_session"
BAG_COOKIE = "stoffwende_bag"
buyers = table("buyers", column("id"), column("email"), column("password_hash"), column("bag_id"))
sessions = table("buyer_sessions", column("token_hash"), column("buyer_id"), column("expires_at"))
bookmarks = table("buyer_bookmarks", column("buyer_id"), column("fabric_id"))
bags = table("buyer_bags", column("id"), column("token_hash"))
lines = table("buyer_bag_items", column("bag_id"), column("fabric_id"))


class Login(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=128)


class Registration(Login):
    password: SecretStr = Field(min_length=8, max_length=128)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def current_buyer(db, request):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        stmt = select(buyers.c.id, buyers.c.email, buyers.c.bag_id).join_from(
            buyers, sessions, sessions.c.buyer_id == buyers.c.id
        ).where(sessions.c.token_hash == digest(token), sessions.c.expires_at > time.time())
        row = db.execute(stmt).mappings().one_or_none()
        if row:
            return row
    raise HTTPException(401, "Please sign in as a buyer.")


def open_session(db, request, response, buyer):
    guest = request.cookies.get(BAG_COOKIE)
    if guest:
        guest_id = db.scalar(select(bags.c.id).where(bags.c.token_hash == digest(guest)))
        if guest_id is not None and guest_id != buyer["bag_id"]:
            # The guest's latest selection wins for overlapping fabrics.
            guest_fabrics = select(lines.c.fabric_id).where(lines.c.bag_id == guest_id)
            db.execute(delete(lines).where(lines.c.bag_id == buyer["bag_id"],
                                           lines.c.fabric_id.in_(guest_fabrics)))
            db.execute(update(lines).where(lines.c.bag_id == guest_id).values(bag_id=buyer["bag_id"]))
    now = int(time.time())
    old = request.cookies.get(SESSION_COOKIE, "")
    db.execute(delete(sessions).where((sessions.c.expires_at <= now) | (sessions.c.token_hash == digest(old))))
    token = secrets.token_urlsafe(32)
    db.execute(sessions.insert().values(token_hash=digest(token), buyer_id=buyer["id"],
                                        expires_at=now + SESSION_SECONDS))
    response.set_cookie(SESSION_COOKIE, token, max_age=SESSION_SECONDS, path="/api",
                        httponly=True, secure=True, samesite="lax")
    response.delete_cookie(BAG_COOKIE, path="/api/bag", secure=True, httponly=True)
    response.headers["Cache-Control"] = "no-store"
    return {"email": buyer["email"]}


# The guest cookie is scoped to /api/bag. Sign-in claims the bag atomically.
@router.post("/api/bag/buyers/register", status_code=201)
def register(details: Registration, request: Request, response: Response):
    email = str(details.email).lower()
    password_hash = password_hasher.hash(details.password.get_secret_value())
    with engine.begin() as db:
        bag_id = db.execute(bags.insert().values(token_hash=digest(secrets.token_urlsafe(32)))).lastrowid
        result = db.execute(insert(buyers).values(email=email, password_hash=password_hash, bag_id=bag_id)
                            .on_conflict_do_nothing(index_elements=["email"]))
        if not result.rowcount:
            raise HTTPException(409, "Email already registered. Please log in.")
        return open_session(db, request, response, {"id": result.lastrowid, "email": email, "bag_id": bag_id})


@router.post("/api/bag/buyers/login")
def login(details: Login, request: Request, response: Response):
    with engine.connect() as db:
        buyer = db.execute(select(buyers).where(buyers.c.email == str(details.email).lower())).mappings().one_or_none()
    if not buyer:
        raise HTTPException(401, "Incorrect email or password.")
    try:
        password_hasher.verify(buyer["password_hash"], details.password.get_secret_value())
    except VerifyMismatchError:
        raise HTTPException(401, "Incorrect email or password.") from None
    with engine.begin() as db:
        db.exec_driver_sql("BEGIN IMMEDIATE")
        return open_session(db, request, response, buyer)


@router.get("/api/buyers/me")
def me(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        return {"email": current_buyer(db, request)["email"]}


@router.post("/api/buyers/logout", status_code=204)
def logout(request: Request):
    with engine.begin() as db:
        db.execute(delete(sessions).where(sessions.c.token_hash == digest(request.cookies.get(SESSION_COOKIE, ""))))
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, path="/api", secure=True, httponly=True)
    return response


@router.get("/api/buyers/bookmarks")
def saved_fabrics(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        buyer = current_buyer(db, request)
        return db.scalars(select(bookmarks.c.fabric_id).where(bookmarks.c.buyer_id == buyer["id"])
                          .order_by(bookmarks.c.fabric_id)).all()


@router.put("/api/buyers/bookmarks/{fabric_id}", status_code=204)
def save_fabric(fabric_id: int, request: Request):
    with engine.begin() as db:
        buyer = current_buyer(db, request)
        if not db.scalar(select(fabrics.c.id).where(fabrics.c.id == fabric_id)):
            raise HTTPException(404, "Fabric not found.")
        db.execute(insert(bookmarks).values(buyer_id=buyer["id"], fabric_id=fabric_id).on_conflict_do_nothing())
    return Response(status_code=204)


@router.delete("/api/buyers/bookmarks/{fabric_id}", status_code=204)
def unsave_fabric(fabric_id: int, request: Request):
    with engine.begin() as db:
        buyer = current_buyer(db, request)
        db.execute(delete(bookmarks).where(bookmarks.c.buyer_id == buyer["id"], bookmarks.c.fabric_id == fabric_id))
    return Response(status_code=204)


orders = table("orders", column("id"), column("buyer_bag_id"), column("reference"),
               column("created_at"), column("total_cents"))
order_items = table("order_items", column("id"), column("order_id"), column("fabric_name"),
                    column("quantity_metres"), column("fulfilment"), column("subtotal_cents"))


@router.get("/api/buyers/orders")
def buyer_orders(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        buyer = current_buyer(db, request)
        statement = (
            select(orders.c.reference, orders.c.created_at, orders.c.total_cents,
                   order_items.c.fabric_name, order_items.c.quantity_metres,
                   order_items.c.fulfilment, order_items.c.subtotal_cents)
            .select_from(orders.join(order_items, orders.c.id == order_items.c.order_id))
            .where(orders.c.buyer_bag_id == buyer["bag_id"])
            .order_by(orders.c.created_at.desc(), orders.c.id.desc(), order_items.c.id)
        )
        history = {}
        for row in db.execute(statement).mappings():
            reference = row["reference"]
            if reference not in history:
                history[reference] = {
                    "reference": reference,
                    "created_at": row["created_at"].replace(" ", "T") + "Z",
                    "total_cents": row["total_cents"],
                    "items": [],
                }
            history[reference]["items"].append({
                "name": row["fabric_name"],
                "quantity_metres": row["quantity_metres"],
                "fulfilment": row["fulfilment"],
                "subtotal_cents": row["subtotal_cents"],
            })
    return list(history.values())
