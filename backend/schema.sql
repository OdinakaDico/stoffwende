CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fabrics (
    id INTEGER PRIMARY KEY,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    name TEXT NOT NULL,
    fabric_type TEXT NOT NULL,
    colour TEXT NOT NULL,
    composition TEXT NOT NULL,
    price_cents_per_metre INTEGER NOT NULL CHECK(price_cents_per_metre > 0),
    available_metres REAL NOT NULL CHECK(available_metres >= 0),
    minimum_order_metres REAL NOT NULL CHECK(minimum_order_metres > 0),
    width_cm REAL NOT NULL CHECK(width_cm > 0),
    pickup BOOLEAN NOT NULL CHECK(pickup IN (0,1)),
    delivery_from_metres REAL CHECK(delivery_from_metres > 0)
);
