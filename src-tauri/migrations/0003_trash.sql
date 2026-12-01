-- Pages in the trash have the time they were trashed in `deleted_at`; active
-- pages have NULL. Trashing a page stamps its whole subtree with the same value,
-- so restoring brings back exactly what was trashed together.
ALTER TABLE pages ADD COLUMN deleted_at INTEGER;

CREATE INDEX idx_pages_workspace_deleted ON pages (workspace_id, deleted_at);
