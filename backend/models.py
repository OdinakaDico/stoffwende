"""SQLAlchemy mappings for the versioned SQLite schema."""

from sqlalchemy import (
    Boolean,
    Float,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Supplier(Base):
    __tablename__ = "suppliers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    city: Mapped[str] = mapped_column(String)


class Fabric(Base):
    __tablename__ = "fabrics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    supplier_id: Mapped[int] = mapped_column(Integer, ForeignKey("suppliers.id"))
    name: Mapped[str] = mapped_column(String)
    fabric_type: Mapped[str] = mapped_column(String)
    colour: Mapped[str] = mapped_column(String)
    composition: Mapped[str] = mapped_column(String)
    price_cents_per_metre: Mapped[int] = mapped_column(Integer)
    available_metres: Mapped[float] = mapped_column(Float)
    minimum_order_metres: Mapped[float] = mapped_column(Float)
    width_cm: Mapped[float] = mapped_column(Float)
    pickup: Mapped[bool] = mapped_column(Boolean)
    delivery_from_metres: Mapped[float | None] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String, server_default="published")
    revision: Mapped[int] = mapped_column(Integer, server_default="1")
    region: Mapped[str] = mapped_column(String, server_default="")
    description: Mapped[str] = mapped_column(String, server_default="")
    delivery_fee_cents: Mapped[int] = mapped_column(Integer, server_default="0")


class SupplierAccount(Base):
    __tablename__ = "supplier_accounts"

    supplier_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("suppliers.id"), primary_key=True
    )
    email: Mapped[str] = mapped_column(String(collation="NOCASE"), unique=True)
    password_hash: Mapped[str] = mapped_column(String)


class SupplierSession(Base):
    __tablename__ = "supplier_sessions"

    token_hash: Mapped[str] = mapped_column(String, primary_key=True)
    supplier_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("supplier_accounts.supplier_id", ondelete="CASCADE")
    )
    expires_at: Mapped[int] = mapped_column(Integer)


class BuyerBag(Base):
    __tablename__ = "buyer_bags"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String, unique=True)


class BagItem(Base):
    __tablename__ = "buyer_bag_items"
    __table_args__ = (UniqueConstraint("bag_id", "fabric_id", "fulfilment"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bag_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("buyer_bags.id", ondelete="CASCADE")
    )
    fabric_id: Mapped[int] = mapped_column(Integer, ForeignKey("fabrics.id"))
    quantity_metres: Mapped[float] = mapped_column(Float)
    fulfilment: Mapped[str] = mapped_column(String)


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    reference: Mapped[str] = mapped_column(String, unique=True)
    buyer_bag_id: Mapped[int] = mapped_column(Integer, ForeignKey("buyer_bags.id"))
    created_at: Mapped[str] = mapped_column(
        String, server_default=func.current_timestamp()
    )
    total_cents: Mapped[int] = mapped_column(Integer)


class OrderItem(Base):
    __tablename__ = "order_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(Integer, ForeignKey("orders.id"))
    fabric_id: Mapped[int] = mapped_column(Integer, ForeignKey("fabrics.id"))
    supplier_id: Mapped[int] = mapped_column(Integer, ForeignKey("suppliers.id"))
    fabric_name: Mapped[str] = mapped_column(String)
    quantity_metres: Mapped[float] = mapped_column(Float)
    price_cents_per_metre: Mapped[int] = mapped_column(Integer)
    subtotal_cents: Mapped[int] = mapped_column(Integer)
    fulfilment: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, server_default="confirmed")
    delivery_fee_cents: Mapped[int] = mapped_column(Integer, server_default="0")


class Buyer(Base):
    __tablename__ = "buyers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(collation="NOCASE"), unique=True)
    password_hash: Mapped[str] = mapped_column(String)
    bag_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("buyer_bags.id"), unique=True
    )


class BuyerSession(Base):
    __tablename__ = "buyer_sessions"

    token_hash: Mapped[str] = mapped_column(String, primary_key=True)
    buyer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("buyers.id", ondelete="CASCADE")
    )
    expires_at: Mapped[int] = mapped_column(Integer)


class Bookmark(Base):
    __tablename__ = "buyer_bookmarks"

    buyer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("buyers.id", ondelete="CASCADE"), primary_key=True
    )
    fabric_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("fabrics.id", ondelete="CASCADE"), primary_key=True
    )


class FabricPhoto(Base):
    __tablename__ = "fabric_photos"

    fabric_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("fabrics.id", ondelete="CASCADE"), primary_key=True
    )
    content: Mapped[bytes] = mapped_column(LargeBinary)


class SupplierProfile(Base):
    __tablename__ = "supplier_profiles"

    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="CASCADE"), primary_key=True)
    bio: Mapped[str] = mapped_column(String, server_default="")
    website: Mapped[str] = mapped_column(String, server_default="")
    inquiry_email: Mapped[str] = mapped_column(String, server_default="")
    phone: Mapped[str] = mapped_column(String, server_default="")
    revision: Mapped[int] = mapped_column(Integer, server_default="0")
    picture: Mapped[bytes | None] = mapped_column(LargeBinary)
    picture_revision: Mapped[int] = mapped_column(Integer, server_default="0")
