CREATE TABLE pages (
    id         INTEGER PRIMARY KEY,
    parent_id  INTEGER REFERENCES pages (id) ON DELETE CASCADE,
    title      TEXT    NOT NULL DEFAULT '',
    icon       TEXT,
    content    TEXT    NOT NULL DEFAULT '[]',
    position   REAL    NOT NULL,
    archived   INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);

CREATE INDEX idx_pages_parent_position ON pages (parent_id, position);

-- rowid always equals pages.id; kept in sync by the application inside transactions.
CREATE VIRTUAL TABLE pages_fts USING fts5 (
    title,
    body,
    tokenize = 'unicode61 remove_diacritics 2'
);
