-- A banner at the top of a page: a stored image (`perai-media://` URL) or one
-- of the app's preset backgrounds (`preset:<name>`), and for images the
-- vertical position shown, from 0 (top) to 100 (bottom).
ALTER TABLE pages ADD COLUMN cover TEXT;
ALTER TABLE pages ADD COLUMN cover_position REAL NOT NULL DEFAULT 50;
