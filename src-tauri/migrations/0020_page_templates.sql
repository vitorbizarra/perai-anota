-- The user's own page templates: a copy of a page, taken when it was saved as
-- one, so later changes to the page do not change it. They belong to no
-- workspace and are offered in all of them.
CREATE TABLE page_templates (
    id             INTEGER PRIMARY KEY,
    title          TEXT    NOT NULL,
    icon           TEXT,
    content        TEXT    NOT NULL,
    cover          TEXT,
    cover_position REAL    NOT NULL DEFAULT 50,
    full_width     INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);
