-- How a workspace is shown: an emoji icon, or its initials on a background
-- color (a key from `workspaces::WORKSPACE_COLORS`). NULL color means the
-- default color, picked from the workspace id.
ALTER TABLE workspaces ADD COLUMN icon TEXT;
ALTER TABLE workspaces ADD COLUMN color TEXT;
