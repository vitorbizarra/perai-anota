-- Repeating events. `recurrence` holds the rule as an iCalendar RRULE value
-- (see `db::recurrence`), e.g. FREQ=WEEKLY;BYDAY=MO,WE; NULL for an event
-- that takes place once. The start and end dates are the first occurrence's.
ALTER TABLE events ADD COLUMN recurrence TEXT;

-- Days a repeating event skips (iCalendar's EXDATE): the occurrences deleted
-- on their own, or moved out of the series when edited on their own.
CREATE TABLE event_exceptions (
    event_id INTEGER NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    date     TEXT    NOT NULL,
    PRIMARY KEY (event_id, date)
) WITHOUT ROWID;
