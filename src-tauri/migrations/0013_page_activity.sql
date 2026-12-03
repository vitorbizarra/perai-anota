-- The days each page was written on, for the start screen's activity map and
-- "On this day". One row per page and local day; `edits` counts the saves.
CREATE TABLE page_activity (
    page_id INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    day     TEXT    NOT NULL,
    edits   INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (page_id, day)
) WITHOUT ROWID;

-- Pages written before this table: the day each was created and last edited.
INSERT OR IGNORE INTO page_activity (page_id, day)
SELECT id, date(created_at / 1000, 'unixepoch', 'localtime') FROM pages;

INSERT OR IGNORE INTO page_activity (page_id, day)
SELECT id, date(updated_at / 1000, 'unixepoch', 'localtime') FROM pages;
