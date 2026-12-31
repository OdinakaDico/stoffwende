ALTER TABLE fabrics ADD COLUMN status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published', 'paused'));
ALTER TABLE fabrics ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
