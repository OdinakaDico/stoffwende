from contextlib import asynccontextmanager
from typing import Literal

from .accounts import router as accounts_router
from .auth import get_current_supplier
from .models import FabricPhoto
from .photos import listing_photo
from .config import PHOTO_BYTES

from .orders import router as orders_router
from .bag import router as bag_router
from .buyers import router as buyers_router
from pathlib import Path
from fastapi.staticfiles import StaticFiles

from fastapi import Depends, FastAPI, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from sqlalchemy import func, select

from .catalogue import fabric_details, fabrics, suppliers
from .database import engine, initialize


@asynccontextmanager
async def lifespan(app):
    initialize()
    yield


app = FastAPI(title="StoffWende catalogue", version="0.1.0", lifespan=lifespan)
app.include_router(accounts_router)
app.include_router(bag_router)
app.include_router(buyers_router)
app.include_router(orders_router)

class Fabric(BaseModel):
    id: int
    supplier_id: int
    supplier: str
    city: str
    name: str
    fabric_type: str
    colour: str
    composition: str
    price_cents_per_metre: int
    available_metres: float
    minimum_order_metres: float
    width_cm: float
    pickup: bool
    delivery_from_metres: float | None
    region: str
    description: str
    has_photo: bool
    delivery_fee_cents: int
    status: Literal["published", "paused"]
    revision: int


@app.get("/api/fabrics", response_model=list[Fabric])
def catalogue(
    q: str = Query("", max_length=120),
    fabric_type: list[str] = Query(default=[]),
    city: str | None = None,
    max_price_cents: int | None = Query(None, ge=0),
    max_minimum_metres: float | None = Query(None, gt=0),
    fulfilment: Literal["pickup", "delivery"] | None = None,
    sort: Literal["featured", "price_asc", "price_desc"] = "featured",
):
    f = fabrics.c
    statement = fabric_details.where(f.status == "published", f.available_metres >= f.minimum_order_metres)
    if q.strip():
        searchable = (
            f.name + " " + f.fabric_type + " " + f.composition + " " + f.colour
            + " " + suppliers.c.city + " " + suppliers.c.name
        )
        statement = statement.where(func.instr(func.lower(searchable), func.lower(q.strip())) > 0)
    if fabric_type:
        statement = statement.where(f.fabric_type.collate("NOCASE").in_(fabric_type))
    if city is not None:
        statement = statement.where(suppliers.c.city.collate("NOCASE") == city)
    if max_price_cents is not None:
        statement = statement.where(f.price_cents_per_metre <= max_price_cents)
    if max_minimum_metres is not None:
        statement = statement.where(f.minimum_order_metres <= max_minimum_metres)
    if fulfilment == "pickup":
        statement = statement.where(f.pickup.is_(True))
    if fulfilment == "delivery":
        statement = statement.where(f.delivery_from_metres <= f.available_metres)
    if sort == "price_asc":
        statement = statement.order_by(f.price_cents_per_metre)
    elif sort == "price_desc":
        statement = statement.order_by(f.price_cents_per_metre.desc())
    with engine.connect() as db:
        return db.execute(statement.order_by(f.id)).mappings().all()


@app.get("/api/suppliers/fabrics", response_model=list[Fabric])
def own_fabrics(response: Response, supplier: dict = Depends(get_current_supplier)):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as db:
        return db.execute(fabric_details.where(fabrics.c.supplier_id == supplier["supplier_id"])
                          .order_by(fabrics.c.id.desc())).mappings().all()


@app.get("/api/fabrics/{fabric_id}/photo")
def fabric_photo(fabric_id: int):
    with engine.connect() as db:
        content = db.scalar(select(FabricPhoto.content).where(FabricPhoto.fabric_id == fabric_id))
    if content is None:
        raise HTTPException(404, "Photo not found.")
    return Response(content, media_type="image/jpeg")


@app.get("/api/fabrics/{fabric_id}", response_model=Fabric)
def fabric(fabric_id: int):
    with engine.connect() as db:
        row = db.execute(fabric_details.where(fabrics.c.id == fabric_id, fabrics.c.status == "published")).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Fabric not found")
    return dict(row)


frontend_dir = Path(__file__).resolve().parent.parent / "frontend"

app.mount(
    "/static",
    StaticFiles(directory=frontend_dir / "static"),
    name="static",
)
app.mount(
    "/shop",
    StaticFiles(directory=frontend_dir / "templates", html=True),
    name="shop",
)


@app.get("/", include_in_schema=False)
def api_home():
    from fastapi.responses import RedirectResponse

    return RedirectResponse("/shop/")

class FabricTerms(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    name: str = Field(min_length=1, max_length=120)
    fabric_type: str = Field(min_length=1, max_length=80)
    colour: str = Field(min_length=1, max_length=80)
    composition: str = Field(min_length=1, max_length=200)
    price_cents_per_metre: int = Field(gt=0, le=2_147_483_647)
    available_metres: float = Field(ge=0)
    minimum_order_metres: float = Field(gt=0)
    width_cm: float = Field(gt=0)
    pickup: bool
    delivery_from_metres: float | None = Field(default=None, gt=0)

    region: str = Field(default="", max_length=80)
    description: str = Field(default="", max_length=1000)
    photo: str | None = Field(default=None, max_length=4 * ((PHOTO_BYTES + 2) // 3))
    delivery_fee_cents: int = Field(default=0, ge=0, le=2_147_483_647)

    @model_validator(mode="after")
    def check_order_terms(self):
        if self.delivery_from_metres is None:
            if self.delivery_fee_cents:
                raise ValueError("A delivery fee requires seller delivery.")
            if not self.pickup:
                raise ValueError("Offer pickup or enter a delivery minimum.")
        elif self.delivery_from_metres < self.minimum_order_metres:
            raise ValueError(
                "The delivery minimum must be at least the minimum order."
            )
        return self


class FabricCreate(FabricTerms):
    @model_validator(mode="after")
    def check_opening_stock(self):
        if self.minimum_order_metres > self.available_metres:
            raise ValueError("The minimum order exceeds the available stock.")
        if self.delivery_from_metres is not None and self.delivery_from_metres > self.available_metres:
            raise ValueError("The delivery minimum exceeds the available stock.")
        return self


@app.post("/api/fabrics", response_model=Fabric, status_code=201)
def publish_fabric(
    details: FabricCreate,
    supplier: dict = Depends(get_current_supplier),
):
    values = details.model_dump(exclude={"photo"})
    image = listing_photo(details.photo) if details.photo is not None else None
    values["supplier_id"] = supplier["supplier_id"]

    with engine.begin() as db:
        result = db.execute(fabrics.insert().values(values))
        fabric_id = result.inserted_primary_key[0]
        if image is not None:
            db.execute(FabricPhoto.__table__.insert().values(fabric_id=fabric_id, content=image))
        return dict(db.execute(fabric_details.where(fabrics.c.id == fabric_id)).mappings().one())


class FabricEdit(FabricTerms):
    revision: int = Field(ge=1)


class ListingStatus(BaseModel):
    status: Literal["published", "paused"]
    revision: int = Field(ge=1)


def update_owned_listing(db, fabric_id, supplier_id, revision, values):
    owner = (fabrics.c.id == fabric_id) & (fabrics.c.supplier_id == supplier_id)
    updated = db.execute(fabrics.update().where(owner, fabrics.c.revision == revision)
                         .values(**values, revision=fabrics.c.revision + 1))
    if not updated.rowcount:
        if db.scalar(select(fabrics.c.id).where(owner)) is None:
            raise HTTPException(404, "Listing not found.")
        raise HTTPException(409, "This listing has changed. Refresh the workspace before updating it.")


@app.put("/api/suppliers/fabrics/{fabric_id}", status_code=204)
def edit_listing(fabric_id: int, details: FabricEdit, supplier: dict = Depends(get_current_supplier)):
    image = listing_photo(details.photo) if details.photo is not None else None
    with engine.begin() as db:
        update_owned_listing(db, fabric_id, supplier["supplier_id"], details.revision,
                             details.model_dump(exclude={"revision", "photo"}))
        if image is not None:
            photos = FabricPhoto.__table__
            db.execute(photos.delete().where(photos.c.fabric_id == fabric_id))
            db.execute(photos.insert().values(fabric_id=fabric_id, content=image))
    return Response(status_code=204)


@app.patch("/api/suppliers/fabrics/{fabric_id}/status", status_code=204)
def set_listing_status(fabric_id: int, details: ListingStatus, supplier: dict = Depends(get_current_supplier)):
    with engine.begin() as db:
        update_owned_listing(db, fabric_id, supplier["supplier_id"], details.revision, {"status": details.status})
    return Response(status_code=204)
