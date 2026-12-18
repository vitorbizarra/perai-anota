-- Choosing which workspaces sync with each paired computer.
--
-- A deletion now names the workspace the row was in, so it reaches only
-- devices that sync that workspace: one that stopped syncing it keeps its
-- own copy whole. Rows deleted with their whole workspace leave it NULL, as
-- the workspace's own deletion carries theirs.

ALTER TABLE sync_tombstones ADD COLUMN workspace_uid TEXT;

DROP TRIGGER workspaces_sync_delete;
DROP TRIGGER pages_sync_delete;
DROP TRIGGER labels_sync_delete;
DROP TRIGGER events_sync_delete;

CREATE TRIGGER workspaces_sync_delete AFTER DELETE ON workspaces BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at, workspace_uid)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER), OLD.uid);
END;

CREATE TRIGGER pages_sync_delete AFTER DELETE ON pages BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at, workspace_uid)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER),
        (SELECT uid FROM workspaces WHERE id = OLD.workspace_id));
END;

CREATE TRIGGER labels_sync_delete AFTER DELETE ON labels BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at, workspace_uid)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER),
        (SELECT uid FROM workspaces WHERE id = OLD.workspace_id));
END;

CREATE TRIGGER events_sync_delete AFTER DELETE ON events BEGIN
    INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at, workspace_uid)
    VALUES (OLD.uid, CAST(unixepoch('subsec') * 1000 AS INTEGER),
        (SELECT uid FROM workspaces WHERE id = OLD.workspace_id));
END;

-- On the phone: for each paired computer, the workspaces it syncs (1) and
-- the ones it does not (0). A workspace with no row is new: the app asks.
CREATE TABLE sync_scope (
    device_id     TEXT    NOT NULL REFERENCES sync_peers (device_id) ON DELETE CASCADE,
    workspace_uid TEXT    NOT NULL,
    included      INTEGER NOT NULL CHECK (included IN (0, 1)),
    PRIMARY KEY (device_id, workspace_uid)
) WITHOUT ROWID;
