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
CREATE TABLE IF NOT EXISTS supplier_accounts (
    supplier_id INTEGER PRIMARY KEY REFERENCES suppliers(id),
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS supplier_sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    supplier_id INTEGER NOT NULL REFERENCES supplier_accounts(supplier_id)
        ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS buyer_bags (
    id INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS buyer_bag_items (
    id INTEGER PRIMARY KEY,
    bag_id INTEGER NOT NULL REFERENCES buyer_bags(id) ON DELETE CASCADE,
    fabric_id INTEGER NOT NULL REFERENCES fabrics(id),
    quantity_metres REAL NOT NULL CHECK(quantity_metres > 0),
    fulfilment TEXT NOT NULL CHECK(fulfilment IN ('pickup', 'delivery')),
    UNIQUE (bag_id, fabric_id, fulfilment)
);
