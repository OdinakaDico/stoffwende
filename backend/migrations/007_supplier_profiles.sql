CREATE TABLE supplier_profiles (
    supplier_id INTEGER PRIMARY KEY REFERENCES suppliers(id) ON DELETE CASCADE,
    bio TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    inquiry_email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    revision INTEGER NOT NULL DEFAULT 0,
    picture BLOB,
    picture_revision INTEGER NOT NULL DEFAULT 0
);
