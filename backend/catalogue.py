from sqlalchemy import Boolean, Column, Float, ForeignKey, Integer, MetaData, Table, Text, select

# The versioned migrations own schema creation. These tables describe the
# columns used by the catalogue queries.
metadata = MetaData()
suppliers = Table(
    "suppliers", metadata,
    Column("id", Integer, primary_key=True),
    Column("name", Text, nullable=False),
    Column("city", Text, nullable=False),
)
fabrics = Table(
    "fabrics", metadata,
    Column("id", Integer, primary_key=True),
    Column("supplier_id", ForeignKey("suppliers.id"), nullable=False),
    Column("name", Text, nullable=False),
    Column("fabric_type", Text, nullable=False),
    Column("colour", Text, nullable=False),
    Column("composition", Text, nullable=False),
    Column("price_cents_per_metre", Integer, nullable=False),
    Column("available_metres", Float, nullable=False),
    Column("minimum_order_metres", Float, nullable=False),
    Column("width_cm", Float, nullable=False),
    Column("pickup", Boolean, nullable=False),
    Column("delivery_from_metres", Float),
)
fabric_details = select(
    fabrics, suppliers.c.name.label("supplier"), suppliers.c.city
).select_from(fabrics.join(suppliers))
