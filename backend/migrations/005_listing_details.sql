ALTER TABLE fabrics ADD COLUMN region TEXT NOT NULL DEFAULT '';
ALTER TABLE fabrics ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE fabrics ADD COLUMN delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee_cents >= 0);
CREATE TABLE fabric_photos (
    fabric_id INTEGER PRIMARY KEY REFERENCES fabrics(id) ON DELETE CASCADE,
    content BLOB NOT NULL
);
ALTER TABLE order_items ADD COLUMN delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee_cents >= 0);
