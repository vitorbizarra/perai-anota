-- Favorite pages are listed in the start screen's "Favorites" widget.
ALTER TABLE pages ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
