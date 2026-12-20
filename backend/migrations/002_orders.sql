CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    buyer_bag_id INTEGER NOT NULL REFERENCES buyer_bags(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    total_cents INTEGER NOT NULL CHECK (total_cents >= 0)
);

CREATE TABLE order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    fabric_id INTEGER NOT NULL REFERENCES fabrics(id),
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    fabric_name TEXT NOT NULL,
    quantity_metres REAL NOT NULL CHECK (quantity_metres > 0),
    price_cents_per_metre INTEGER NOT NULL CHECK (price_cents_per_metre > 0),
    subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
    fulfilment TEXT NOT NULL CHECK (fulfilment IN ('pickup', 'delivery'))
);

CREATE INDEX order_items_by_order ON order_items(order_id);
CREATE INDEX order_items_by_supplier ON order_items(supplier_id);