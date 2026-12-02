-- Favorite workspaces are listed first in the workspace menu.
ALTER TABLE workspaces ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
