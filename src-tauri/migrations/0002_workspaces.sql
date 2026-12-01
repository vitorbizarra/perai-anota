CREATE TABLE workspaces (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL DEFAULT '',
    position   REAL    NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);

-- Every existing page moves to a first workspace. Its empty name is shown with
-- a default, translated label by the frontend.
INSERT INTO workspaces (id, name, position) VALUES (1, '', 1);

-- Rebuild `pages` to add `workspace_id` with a foreign key, following SQLite's
-- documented table-rebuild procedure (runs with foreign keys off).
CREATE TABLE pages_new (
    id           INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    parent_id    INTEGER REFERENCES pages (id) ON DELETE CASCADE,
    title        TEXT    NOT NULL DEFAULT '',
    icon         TEXT,
    content      TEXT    NOT NULL DEFAULT '[]',
    position     REAL    NOT NULL,
    archived     INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    created_at   INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at   INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);

INSERT INTO pages_new (
    id, workspace_id, parent_id, title, icon, content, position, archived, created_at, updated_at
)
SELECT id, 1, parent_id, title, icon, content, position, archived, created_at, updated_at
FROM pages;

DROP TABLE pages;
ALTER TABLE pages_new RENAME TO pages;

CREATE INDEX idx_pages_workspace_parent_position ON pages (workspace_id, parent_id, position);
