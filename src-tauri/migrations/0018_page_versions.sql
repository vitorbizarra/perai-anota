-- Earlier states of each page, for its version history. A row is written when
-- a save is about to replace content that has not been kept yet (see
-- `db::versions`), and old rows are thinned out over time.
CREATE TABLE page_versions (
    id       INTEGER PRIMARY KEY,
    page_id  INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    title    TEXT    NOT NULL,
    content  TEXT    NOT NULL,
    -- When the page looked like this: its `updated_at` back then.
    saved_at INTEGER NOT NULL,
    -- When the row was written, to space versions out while someone writes.
    taken_at INTEGER NOT NULL
);

CREATE INDEX idx_page_versions_page ON page_versions (page_id, saved_at);
