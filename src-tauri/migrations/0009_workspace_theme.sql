-- A workspace's own theme (a key from `workspaces::WORKSPACE_THEMES`), shown
-- while it is open. NULL follows the app's theme from the settings.
ALTER TABLE workspaces ADD COLUMN theme TEXT;
