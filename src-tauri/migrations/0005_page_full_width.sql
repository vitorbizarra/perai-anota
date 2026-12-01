-- Whether a page uses the whole width of the window instead of a centered
-- column of text (the "Full width" page option).
ALTER TABLE pages ADD COLUMN full_width INTEGER NOT NULL DEFAULT 0;
