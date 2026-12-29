-- Workspaces in the trash have the time they were trashed in `deleted_at`;
-- active ones have NULL. What is inside keeps its own state, pages in the
-- workspace's trash included, so restoring brings it all back as it was.
ALTER TABLE workspaces ADD COLUMN deleted_at INTEGER;
