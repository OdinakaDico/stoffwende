from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, SecretStr, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from .auth import (
    get_current_supplier,
    logout_session,
    open_session,
    password_hasher,
    verify_password,
)
from .config import SUPPLIER_COOKIE
from .database import engine
from .models import Supplier, SupplierAccount, SupplierSession

router = APIRouter()
BusinessText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class SupplierRegistration(BaseModel):
    company: BusinessText
    city: BusinessText
    email: EmailStr
    password: SecretStr = Field(min_length=8, max_length=128)


class SupplierLogin(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=128)


@router.post("/api/suppliers/register", status_code=201)
def register_supplier(
    details: SupplierRegistration, request: Request, response: Response
):
    encoded = password_hasher.hash(details.password.get_secret_value())
    with engine.begin() as db:
        supplier_id = db.execute(
            insert(Supplier).values(name=details.company, city=details.city)
        ).lastrowid
        result = db.execute(
            insert(SupplierAccount)
            .values(
                supplier_id=supplier_id,
                email=str(details.email).lower(),
                password_hash=encoded,
            )
            .on_conflict_do_nothing(index_elements=["email"])
        )
        if not result.rowcount:
            raise HTTPException(409, "Email already registered.")
        open_session(
            db,
            request,
            response,
            SupplierSession,
            SUPPLIER_COOKIE,
            "/",
            supplier_id=supplier_id,
        )
    return {
        "supplier_id": supplier_id,
        "company": details.company,
        "city": details.city,
    }


@router.post("/api/suppliers/login")
def login_supplier(details: SupplierLogin, request: Request, response: Response):
    with engine.begin() as db:
        row = (
            db.execute(
                select(
                    Supplier.id,
                    Supplier.name,
                    Supplier.city,
                    SupplierAccount.password_hash,
                )
                .join(SupplierAccount, SupplierAccount.supplier_id == Supplier.id)
                .where(SupplierAccount.email == str(details.email).lower())
            )
            .mappings()
            .one_or_none()
        )
        verify_password(
            row and row["password_hash"], details.password.get_secret_value()
        )
        open_session(
            db,
            request,
            response,
            SupplierSession,
            SUPPLIER_COOKIE,
            "/",
            supplier_id=row["id"],
        )
    return {"supplier_id": row["id"], "company": row["name"], "city": row["city"]}


@router.get("/api/suppliers/me")
def supplier_me(response: Response, supplier: dict = Depends(get_current_supplier)):
    response.headers["Cache-Control"] = "no-store"
    return supplier


@router.post("/api/suppliers/logout", status_code=204)
def logout_supplier(request: Request):
    return logout_session(request, SupplierSession, SUPPLIER_COOKIE, "/")
