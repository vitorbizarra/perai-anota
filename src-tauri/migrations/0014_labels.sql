-- Labels: colored badges a page can carry, defined per workspace. `color` is
-- a `WORKSPACE_COLORS` key. Names are unique in a workspace, ignoring case.
CREATE TABLE labels (
    id           INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    name         TEXT    NOT NULL,
    color        TEXT    NOT NULL,
    position     REAL    NOT NULL
);

CREATE UNIQUE INDEX idx_labels_workspace_name ON labels (workspace_id, name COLLATE NOCASE);

CREATE TABLE page_labels (
    page_id  INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    label_id INTEGER NOT NULL REFERENCES labels (id) ON DELETE CASCADE,
    PRIMARY KEY (page_id, label_id)
) WITHOUT ROWID;

CREATE INDEX idx_page_labels_label ON page_labels (label_id);
