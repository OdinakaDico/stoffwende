from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, StringConstraints
from sqlalchemy import select, update
from sqlalchemy.dialects.sqlite import insert

from .auth import get_current_supplier
from .config import PHOTO_BYTES
from .database import engine, write_transaction
from .models import Supplier, SupplierProfile
from .photos import listing_photo

router = APIRouter(tags=["Supplier business profiles"])
BusinessText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class BusinessFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    company: BusinessText
    city: BusinessText
    bio: str = Field("", max_length=500)
    website: Annotated[HttpUrl, Field(max_length=500)] | None = None
    inquiry_email: EmailStr | None = None
    phone: str = Field("", max_length=40)

    def contacts(self):
        return dict(bio=self.bio, website=str(self.website or ""),
                    inquiry_email=str(self.inquiry_email or ""), phone=self.phone)


class BusinessEdit(BusinessFields):
    revision: int = Field(ge=0)


class Picture(BaseModel):
    photo: str = Field(max_length=4 * ((PHOTO_BYTES + 2) // 3))


def profile(db, supplier_id):
    row = db.execute(select(Supplier.id, Supplier.name, Supplier.city, SupplierProfile.bio,
                            SupplierProfile.website, SupplierProfile.inquiry_email, SupplierProfile.phone,
                            SupplierProfile.revision, SupplierProfile.picture_revision)
                     .outerjoin(SupplierProfile).where(Supplier.id == supplier_id)).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Business profile not found.")
    picture_revision = row["picture_revision"]
    return dict(id=row["id"], name=row["name"], city=row["city"], bio=row["bio"] or "",
                website=row["website"] or "", inquiryEmail=row["inquiry_email"] or "",
                phone=row["phone"] or "", revision=row["revision"] or 0,
                pictureUrl=f"/api/suppliers/{supplier_id}/picture?v={picture_revision}" if picture_revision else None)


@router.get("/api/suppliers/{supplier_id}/profile")
def public_profile(supplier_id: int, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        return profile(db, supplier_id)


@router.put("/api/suppliers/me/profile")
def save_business(details: BusinessEdit, supplier: dict = Depends(get_current_supplier)):
    owner = supplier["supplier_id"]
    with write_transaction() as db:
        db.execute(insert(SupplierProfile).values(supplier_id=owner).on_conflict_do_nothing())
        changed = db.execute(update(SupplierProfile)
                             .where(SupplierProfile.supplier_id == owner, SupplierProfile.revision == details.revision)
                             .values(**details.contacts(), revision=SupplierProfile.revision + 1))
        if not changed.rowcount:
            raise HTTPException(409, "Your profile changed. Refresh the page before saving.")
        db.execute(update(Supplier).where(Supplier.id == owner).values(name=details.company, city=details.city))
        return profile(db, owner)


@router.put("/api/suppliers/me/picture")
def save_picture(details: Picture, supplier: dict = Depends(get_current_supplier)):
    owner = supplier["supplier_id"]
    content = listing_photo(details.photo)
    with write_transaction() as db:
        db.execute(insert(SupplierProfile).values(supplier_id=owner, picture=content, picture_revision=1)
                   .on_conflict_do_update(index_elements=["supplier_id"],
                       set_={"picture": content, "picture_revision": SupplierProfile.picture_revision + 1}))
        return {"pictureUrl": profile(db, owner)["pictureUrl"]}


@router.get("/api/suppliers/{supplier_id}/picture")
def public_picture(supplier_id: int):
    with engine.connect() as db:
        content = db.scalar(select(SupplierProfile.picture).where(SupplierProfile.supplier_id == supplier_id))
    if content is None:
        raise HTTPException(404, "Profile picture not found.")
    return Response(content, media_type="image/jpeg")
