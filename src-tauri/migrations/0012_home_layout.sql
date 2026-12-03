-- The start screen's widgets, per workspace, as the JSON the app writes
-- (see `db::home`). NULL shows the default layout.
ALTER TABLE workspaces ADD COLUMN home_layout TEXT;
