import secrets

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, SecretStr
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.sqlite import insert

from .auth import (
    current_buyer,
    digest,
    logout_session,
    open_session,
    password_hasher,
    verify_password,
)
from .config import BAG_COOKIE, BUYER_COOKIE
from .models import Buyer, Bookmark, BuyerBag, BagItem, BuyerSession
from .catalogue import fabrics
from .database import engine, write_transaction

router = APIRouter(tags=["Buyers"])
buyers, bookmarks = Buyer.__table__, Bookmark.__table__
bags, lines = BuyerBag.__table__, BagItem.__table__


class Login(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=128)


class Registration(Login):
    password: SecretStr = Field(min_length=8, max_length=128)


def sign_in(db, request, response, buyer):
    guest = request.cookies.get(BAG_COOKIE)
    if guest:
        guest_id = db.scalar(
            select(bags.c.id).where(bags.c.token_hash == digest(guest))
        )
        if guest_id is not None and guest_id != buyer["bag_id"]:
            # The guest's latest selection wins for overlapping fabrics.
            guest_fabrics = select(lines.c.fabric_id).where(lines.c.bag_id == guest_id)
            db.execute(
                delete(lines).where(
                    lines.c.bag_id == buyer["bag_id"],
                    lines.c.fabric_id.in_(guest_fabrics),
                )
            )
            db.execute(
                update(lines)
                .where(lines.c.bag_id == guest_id)
                .values(bag_id=buyer["bag_id"])
            )
    open_session(
        db, request, response, BuyerSession, BUYER_COOKIE, "/api", buyer_id=buyer["id"]
    )
    response.delete_cookie(BAG_COOKIE, path="/api/bag", secure=True, httponly=True)
    response.headers["Cache-Control"] = "no-store"
    return {"email": buyer["email"]}


# The guest cookie is scoped to /api/bag. Sign-in claims the bag atomically.
@router.post("/api/bag/buyers/register", status_code=201)
def register(details: Registration, request: Request, response: Response):
    email = str(details.email).lower()
    password_hash = password_hasher.hash(details.password.get_secret_value())
    with engine.begin() as db:
        bag_id = db.execute(
            bags.insert().values(token_hash=digest(secrets.token_urlsafe(32)))
        ).lastrowid
        result = db.execute(
            insert(buyers)
            .values(email=email, password_hash=password_hash, bag_id=bag_id)
            .on_conflict_do_nothing(index_elements=["email"])
        )
        if not result.rowcount:
            raise HTTPException(409, "Email already registered. Please log in.")
        return sign_in(
            db,
            request,
            response,
            {"id": result.lastrowid, "email": email, "bag_id": bag_id},
        )


@router.post("/api/bag/buyers/login")
def login(details: Login, request: Request, response: Response):
    with engine.connect() as db:
        buyer = (
            db.execute(
                select(buyers).where(buyers.c.email == str(details.email).lower())
            )
            .mappings()
            .one_or_none()
        )
    verify_password(
        buyer and buyer["password_hash"], details.password.get_secret_value()
    )
    with write_transaction() as db:
        return sign_in(db, request, response, buyer)


@router.get("/api/buyers/me")
def me(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        return {"email": current_buyer(db, request)["email"]}


@router.post("/api/buyers/logout", status_code=204)
def logout(request: Request):
    return logout_session(request, BuyerSession, BUYER_COOKIE, "/api")


@router.get("/api/buyers/bookmarks")
def saved_fabrics(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        buyer = current_buyer(db, request)
        return db.scalars(
            select(bookmarks.c.fabric_id)
            .where(bookmarks.c.buyer_id == buyer["id"])
            .order_by(bookmarks.c.fabric_id)
        ).all()


@router.put("/api/buyers/bookmarks/{fabric_id}", status_code=204)
def save_fabric(fabric_id: int, request: Request):
    with engine.begin() as db:
        buyer = current_buyer(db, request)
        if not db.scalar(select(fabrics.c.id).where(fabrics.c.id == fabric_id)):
            raise HTTPException(404, "Fabric not found.")
        db.execute(
            insert(bookmarks)
            .values(buyer_id=buyer["id"], fabric_id=fabric_id)
            .on_conflict_do_nothing()
        )
    return Response(status_code=204)


@router.delete("/api/buyers/bookmarks/{fabric_id}", status_code=204)
def unsave_fabric(fabric_id: int, request: Request):
    with engine.begin() as db:
        buyer = current_buyer(db, request)
        db.execute(
            delete(bookmarks).where(
                bookmarks.c.buyer_id == buyer["id"], bookmarks.c.fabric_id == fabric_id
            )
        )
    return Response(status_code=204)
