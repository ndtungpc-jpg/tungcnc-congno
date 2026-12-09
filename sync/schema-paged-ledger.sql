CREATE TABLE IF NOT EXISTS sync_ledger_pages(
 generation INTEGER NOT NULL,
 part INTEGER NOT NULL CHECK(part>=0),
 body TEXT NOT NULL,
 PRIMARY KEY(generation,part)
);
CREATE TABLE IF NOT EXISTS sync_ledger_legacy_checkpoint(
 id INTEGER PRIMARY KEY CHECK(id=1),
 version INTEGER NOT NULL,
 data TEXT NOT NULL,
 versions TEXT NOT NULL,
 last_op TEXT
);
