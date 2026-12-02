-- Calendar events. Dates and times are local wall-clock values, kept as text
-- so they never shift with the computer's time zone: dates are YYYY-MM-DD and
-- times HH:MM. An event lasts from its start date to its end date (the same
-- day for a one-day event); without a start time it takes those whole days.
-- `start_time` is on `start_date` and `end_time` on `end_date`.
CREATE TABLE events (
    id           INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    title        TEXT    NOT NULL DEFAULT '',
    start_date   TEXT    NOT NULL,
    end_date     TEXT    NOT NULL CHECK (end_date >= start_date),
    start_time   TEXT,
    end_time     TEXT,
    notes        TEXT    NOT NULL DEFAULT '',
    color        TEXT,
    created_at   INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at   INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);

CREATE INDEX idx_events_workspace_dates ON events (workspace_id, start_date, end_date);
