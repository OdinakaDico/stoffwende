CREATE TABLE buyers (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    bag_id INTEGER NOT NULL UNIQUE REFERENCES buyer_bags(id)
);
CREATE TABLE buyer_sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE TABLE buyer_bookmarks (
    buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
    fabric_id INTEGER NOT NULL REFERENCES fabrics(id) ON DELETE CASCADE,
    PRIMARY KEY (buyer_id, fabric_id)
);
