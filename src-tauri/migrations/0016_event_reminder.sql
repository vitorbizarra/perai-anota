-- How many minutes before an event starts the app reminds of it; NULL for
-- no reminder. A whole-day event counts from 09:00 on its first day.
ALTER TABLE events ADD COLUMN reminder INTEGER;
