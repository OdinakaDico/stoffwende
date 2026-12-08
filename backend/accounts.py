import hashlib
import secrets
import time

from argon2.exceptions import VerifyMismatchError
from fastapi import Response
from fastapi import Depends, Request

from contextlib import closing
from typing import Annotated

from argon2 import PasswordHasher
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field, SecretStr, StringConstraints

from .database import connect


router = APIRouter()
password_hasher = PasswordHasher()
BusinessText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class SupplierRegistration(BaseModel):
    company: BusinessText
    city: BusinessText
    email: EmailStr
    password: SecretStr = Field(min_length=8, max_length=128)


@router.post("/api/suppliers/register", status_code=201)
def register_supplier(details: SupplierRegistration):
    email = str(details.email).lower()
    password_hash = password_hasher.hash(details.password.get_secret_value())

    with closing(connect()) as db, db:
        supplier = db.execute(
            "INSERT INTO suppliers (name, city) VALUES (?, ?)",
            (details.company, details.city),
        )
        supplier_id = supplier.lastrowid

        account = db.execute(
            """
            INSERT INTO supplier_accounts (supplier_id, email, password_hash)
            VALUES (?, ?, ?)
            ON CONFLICT(email) DO NOTHING
            """,
            (supplier_id, email, password_hash),
        )
        if account.rowcount == 0:
            raise HTTPException(status_code=409, detail="Email already registered.")

    return {
        "supplier_id": supplier_id,
        "company": details.company,
        "city": details.city,
    }

SESSION_SECONDS = 8 * 60 * 60
SESSION_COOKIE = "stoffwende_session"


class SupplierLogin(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=128)


@router.post("/api/suppliers/login")
def login_supplier(details: SupplierLogin, response: Response):
    with closing(connect()) as db, db:
        supplier = db.execute(
            """
            SELECT s.id, s.name, s.city, a.password_hash
            FROM supplier_accounts AS a
            JOIN suppliers AS s ON s.id = a.supplier_id
            WHERE a.email = ?
            """,
            (str(details.email).lower(),),
        ).fetchone()

        if supplier is None:
            raise HTTPException(401, "Incorrect email or password.")

        try:
            password_hasher.verify(
                supplier["password_hash"],
                details.password.get_secret_value(),
            )
        except VerifyMismatchError:
            raise HTTPException(401, "Incorrect email or password.") from None

        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
        now = int(time.time())

        db.execute("DELETE FROM supplier_sessions WHERE expires_at <= ?", (now,))
        db.execute(
            """
            INSERT INTO supplier_sessions (token_hash, supplier_id, expires_at)
            VALUES (?, ?, ?)
            """,
            (token_hash, supplier["id"], now + SESSION_SECONDS),
        )

    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        max_age=SESSION_SECONDS,
        path="/",
        httponly=True,
        secure=True,
        samesite="lax",
    )
    return {
        "supplier_id": supplier["id"],
        "company": supplier["name"],
        "city": supplier["city"],
    }

def get_current_supplier(request: Request):
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(401, "Please sign in.")

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    with closing(connect()) as db:
        supplier = db.execute(
            """
            SELECT s.id AS supplier_id, s.name AS company, s.city
            FROM supplier_sessions AS session
            JOIN suppliers AS s ON s.id = session.supplier_id
            WHERE session.token_hash = ? AND session.expires_at > ?
            """,
            (token_hash, int(time.time())),
        ).fetchone()

    if supplier is None:
        raise HTTPException(401, "Please sign in.")

    return dict(supplier)


@router.get("/api/suppliers/me")
def supplier_me(response: Response, supplier: dict = Depends(get_current_supplier)):
    response.headers["Cache-Control"] = "no-store"
    return supplier

@router.post("/api/suppliers/logout")
def logout_supplier(request: Request):
    token = request.cookies.get(SESSION_COOKIE)

    if token:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        with closing(connect()) as db, db:
            db.execute(
                "DELETE FROM supplier_sessions WHERE token_hash = ?",
                (token_hash,),
            )

    response = Response(status_code=204)
    response.delete_cookie(
        key=SESSION_COOKIE,
        path="/",
        secure=True,
        httponly=True,
        samesite="lax",
    )
    return response