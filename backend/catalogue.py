from sqlalchemy import exists, select

from .models import Fabric, FabricPhoto, Supplier

suppliers = Supplier.__table__
fabrics = Fabric.__table__
fabric_details = select(
    fabrics, suppliers.c.name.label("supplier"), suppliers.c.city,
    exists().where(FabricPhoto.fabric_id == fabrics.c.id).label("has_photo"),
).select_from(fabrics.join(suppliers))
