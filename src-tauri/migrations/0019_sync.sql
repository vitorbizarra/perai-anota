-- Syncing with the user's other devices (src/sync).
--
-- Row ids are local to each device, so every synced row gets a `uid` that
-- names it everywhere, and a `changed_at` (ms) for "the latest change wins".
-- Triggers keep both up to date, so no write path has to remember them: a
-- new row gets a random uid, and an update to a synced column moves
-- `changed_at` to now, unless the update sets `changed_at` itself, as sync
-- does when it applies a change made on another device.
--
-- A row deleted for good leaves its uid in `sync_tombstones`, so the other
-- devices delete it too instead of sending it back.

ALTER TABLE workspaces ADD COLUMN uid TEXT;
ALTER TABLE workspaces ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pages ADD COLUMN uid TEXT;
ALTER TABLE pages ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE labels ADD COLUMN uid TEXT;
ALTER TABLE labels ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN uid TEXT;
ALTER TABLE events ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;

UPDATE workspaces SET uid = lower(hex(randomblob(16))), changed_at = created_at;
UPDATE pages SET uid = lower(hex(randomblob(16))), changed_at = max(updated_at, coalesce(deleted_at, 0));
UPDATE labels SET uid = lower(hex(randomblob(16))),
    changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER);
UPDATE events SET uid = lower(hex(randomblob(16))), changed_at = updated_at;

CREATE UNIQUE INDEX idx_workspaces_uid ON workspaces (uid);
CREATE UNIQUE INDEX idx_pages_uid ON pages (uid);
CREATE UNIQUE INDEX idx_labels_uid ON labels (uid);
CREATE UNIQUE INDEX idx_events_uid ON events (uid);

CREATE TABLE sync_tombstones (
    uid        TEXT    PRIMARY KEY,
    deleted_at INTEGER NOT NULL
) WITHOUT ROWID;

-- This device, and the devices it has been paired with.
CREATE TABLE sync_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
) WITHOUT ROWID;

INSERT INTO sync_meta (key, value) VALUES ('device_id', lower(hex(randomblob(16))));

CREATE TABLE sync_peers (
    device_id TEXT    PRIMARY KEY,
    name      TEXT    NOT NULL,
    -- The key agreed on when pairing, which seals every message between the two.
    key       BLOB    NOT NULL,
    last_sync INTEGER
) WITHOUT ROWID;

-- New rows: a uid, and a change time unless sync gave one.

CREATE TRIGGER workspaces_sync_insert AFTER INSERT ON workspaces BEGIN
    UPDATE workspaces SET
        uid = coalesce(NEW.uid, lower(hex(randomblob(16)))),
        changed_at = CASE WHEN NEW.changed_at = 0
            THEN CAST(unixepoch('subsec') * 1000 AS INTEGER) ELSE NEW.changed_at END
    WHERE id = NEW.id;
END;

CREATE TRIGGER pages_sync_insert AFTER INSERT ON pages BEGIN
    UPDATE pages SET
        uid = coalesce(NEW.uid, lower(hex(randomblob(16)))),
        changed_at = CASE WHEN NEW.changed_at = 0
            THEN CAST(unixepoch('subsec') * 1000 AS INTEGER) ELSE NEW.changed_at END
    WHERE id = NEW.id;
END;

CREATE TRIGGER labels_sync_insert AFTER INSERT ON labels BEGIN
    UPDATE labels SET
        uid = coalesce(NEW.uid, lower(hex(randomblob(16)))),
        changed_at = CASE WHEN NEW.changed_at = 0
            THEN CAST(unixepoch('subsec') * 1000 AS INTEGER) ELSE NEW.changed_at END
    WHERE id = NEW.id;
END;

CREATE TRIGGER events_sync_insert AFTER INSERT ON events BEGIN
    UPDATE events SET
        uid = coalesce(NEW.uid, lower(hex(randomblob(16)))),
        changed_at = CASE WHEN NEW.changed_at = 0
            THEN CAST(unixepoch('subsec') * 1000 AS INTEGER) ELSE NEW.changed_at END
    WHERE id = NEW.id;
END;

-- Changes to synced columns. The home screen's layout stays on each device.

CREATE TRIGGER workspaces_sync_update
AFTER UPDATE OF name, icon, color, theme, favorite, position ON workspaces
WHEN NEW.changed_at = OLD.changed_at BEGIN
    UPDATE workspaces SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;

CREATE TRIGGER pages_sync_update
AFTER UPDATE OF workspace_id, parent_id, title, icon, content, position, cover,
    cover_position, full_width, favorite, deleted_at ON pages
WHEN NEW.changed_at = OLD.changed_at BEGIN
    UPDATE pages SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;

CREATE TRIGGER labels_sync_update
AFTER UPDATE OF workspace_id, name, color, position, carried ON labels
WHEN NEW.changed_at = OLD.changed_at BEGIN
    UPDATE labels SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;

CREATE TRIGGER events_sync_update
AFTER UPDATE OF workspace_id, title, start_date, end_date, start_time, end_time,
    notes, color, recurrence, reminder ON events
WHEN NEW.changed_at = OLD.changed_at BEGIN
    UPDATE events SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;

-- A page's labels and an event's skipped dates travel with the page and the
-- event, so changing them changes those. Sync writes them before the row
-- itself, whose change time it then sets.

CREATE TRIGGER page_labels_sync_insert AFTER INSERT ON page_labels BEGIN
    UPDATE pages SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.page_id;
END;

CREATE TRIGGER page_labels_sync_delete AFTER DELETE ON page_labels BEGIN
    UPDATE pages SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = OLD.page_id;
END;

CREATE TRIGGER event_exceptions_sync_insert AFTER INSERT ON event_exceptions BEGIN
    UPDATE events SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.event_id;
END;

CREATE TRIGGER event_exceptions_sync_delete AFTER DELETE ON event_exceptions BEGIN
    UPDATE events SET changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = OLD.event_id;
END;

-- Deleted for good.

CREATE TRIGGER workspaces_sync_delete AFTER DELETE ON workspaces BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;

CREATE TRIGGER pages_sync_delete AFTER DELETE ON pages BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;

CREATE TRIGGER labels_sync_delete AFTER DELETE ON labels BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;

CREATE TRIGGER events_sync_delete AFTER DELETE ON events BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;
