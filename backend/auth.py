import hashlib
import secrets
import time

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, Request, Response
from sqlalchemy import delete, select

from .config import BUYER_COOKIE, SESSION_SECONDS, SUPPLIER_COOKIE
from .database import engine
from .models import Buyer, BuyerSession, Supplier, SupplierSession

password_hasher = PasswordHasher()


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def verify_password(encoded, password):
    if encoded:
        try:
            password_hasher.verify(encoded, password)
            return
        except VerifyMismatchError:
            pass
    raise HTTPException(401, "Incorrect email or password.")


def open_session(db, request, response, model, cookie, path, **owner):
    table = model.__table__
    now = int(time.time())
    old = digest(request.cookies.get(cookie, ""))
    db.execute(
        delete(table).where((table.c.expires_at <= now) | (table.c.token_hash == old))
    )
    token = secrets.token_urlsafe(32)
    db.execute(
        table.insert().values(
            token_hash=digest(token), expires_at=now + SESSION_SECONDS, **owner
        )
    )
    response.set_cookie(
        cookie,
        token,
        max_age=SESSION_SECONDS,
        path=path,
        httponly=True,
        secure=True,
        samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"


def logout_session(request, model, cookie, path):
    with engine.begin() as db:
        db.execute(
            delete(model).where(
                model.token_hash == digest(request.cookies.get(cookie, ""))
            )
        )
    response = Response(status_code=204)
    response.delete_cookie(cookie, path=path, secure=True, httponly=True)
    response.headers["Cache-Control"] = "no-store"
    return response


def buyer_session(db, request):
    return (
        db.execute(
            select(Buyer.id, Buyer.email, Buyer.bag_id)
            .join(BuyerSession, BuyerSession.buyer_id == Buyer.id)
            .where(
                BuyerSession.token_hash
                == digest(request.cookies.get(BUYER_COOKIE, "")),
                BuyerSession.expires_at > time.time(),
            )
        )
        .mappings()
        .one_or_none()
    )


def current_buyer(db, request):
    buyer = buyer_session(db, request)
    if buyer is None:
        raise HTTPException(401, "Please sign in as a buyer.")
    return buyer


def get_current_supplier(request: Request):
    with engine.connect() as db:
        supplier = (
            db.execute(
                select(
                    Supplier.id.label("supplier_id"),
                    Supplier.name.label("company"),
                    Supplier.city,
                )
                .join(SupplierSession, SupplierSession.supplier_id == Supplier.id)
                .where(
                    SupplierSession.token_hash
                    == digest(request.cookies.get(SUPPLIER_COOKIE, "")),
                    SupplierSession.expires_at > time.time(),
                )
            )
            .mappings()
            .one_or_none()
        )
    if supplier is None:
        raise HTTPException(401, "Please sign in as a supplier.")
    return dict(supplier)
