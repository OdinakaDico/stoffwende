from contextlib import asynccontextmanager, closing
from typing import Literal

from .accounts import get_current_supplier, router as accounts_router

from .bag import router as bag_router
from pathlib import Path
from fastapi.staticfiles import StaticFiles

from fastapi import Depends, FastAPI, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .database import connect, initialize


@asynccontextmanager
async def lifespan(app):
    initialize()
    yield


app = FastAPI(title="StoffWende catalogue", version="0.1.0", lifespan=lifespan)
app.include_router(accounts_router)
app.include_router(bag_router)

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


SELECT_FABRIC = """
    SELECT f.*, s.name AS supplier, s.city
    FROM fabrics f JOIN suppliers s ON s.id = f.supplier_id
"""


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
    conditions = ["f.available_metres >= f.minimum_order_metres"]
    values = []
    if q.strip():
        conditions.append("""instr(lower(f.name || ' ' || f.fabric_type || ' ' ||
            f.composition || ' ' || f.colour || ' ' || s.city || ' ' || s.name), lower(?)) > 0""")
        values.append(q.strip())
    if fabric_type:
        placeholders = ", ".join("?" for _ in fabric_type)
        conditions.append(f"f.fabric_type COLLATE NOCASE IN ({placeholders})")
        values.extend(fabric_type)
    for condition, value in [
        ("s.city = ? COLLATE NOCASE", city),
        ("f.price_cents_per_metre <= ?", max_price_cents),
        ("f.minimum_order_metres <= ?", max_minimum_metres),
    ]:
        if value is not None:
            conditions.append(condition)
            values.append(value)
    if fulfilment == "pickup":
        conditions.append("f.pickup = 1")
    if fulfilment == "delivery":
        conditions.append("f.delivery_from_metres <= f.available_metres")
    ordering = {"featured": "f.id", "price_asc": "f.price_cents_per_metre, f.id",
                "price_desc": "f.price_cents_per_metre DESC, f.id"}[sort]
    sql = SELECT_FABRIC + " WHERE " + " AND ".join(conditions) + " ORDER BY " + ordering
    with closing(connect()) as db:
        return [dict(row) for row in db.execute(sql, values)]


@app.get("/api/fabrics/{fabric_id}", response_model=Fabric)
def fabric(fabric_id: int):
    with closing(connect()) as db:
        row = db.execute(SELECT_FABRIC + " WHERE f.id = ?", (fabric_id,)).fetchone()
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

class FabricCreate(BaseModel):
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
    available_metres: float = Field(gt=0)
    minimum_order_metres: float = Field(gt=0)
    width_cm: float = Field(gt=0)
    pickup: bool
    delivery_from_metres: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def check_order_terms(self):
        if self.minimum_order_metres > self.available_metres:
            raise ValueError("The minimum order exceeds the available stock.")

        if self.delivery_from_metres is None:
            if not self.pickup:
                raise ValueError("Offer pickup or enter a delivery minimum.")
        elif not (
            self.minimum_order_metres
            <= self.delivery_from_metres
            <= self.available_metres
        ):
            raise ValueError(
                "The delivery minimum must be between the minimum order and available stock."
            )
        return self


@app.post("/api/fabrics", response_model=Fabric, status_code=201)
def publish_fabric(
    details: FabricCreate,
    supplier: dict = Depends(get_current_supplier),
):
    values = details.model_dump()
    values["supplier_id"] = supplier["supplier_id"]

    with closing(connect()) as db, db:
        cursor = db.execute(
            """
            INSERT INTO fabrics (
                supplier_id, name, fabric_type, colour, composition,
                price_cents_per_metre, available_metres, minimum_order_metres,
                width_cm, pickup, delivery_from_metres
            ) VALUES (
                :supplier_id, :name, :fabric_type, :colour, :composition,
                :price_cents_per_metre, :available_metres, :minimum_order_metres,
                :width_cm, :pickup, :delivery_from_metres
            )
            """,
            values,
        )
        row = db.execute(
            SELECT_FABRIC + " WHERE f.id = ?",
            (cursor.lastrowid,),
        ).fetchone()

    return dict(row)