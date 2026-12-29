use std::collections::HashSet;

use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};

use super::recurrence::{Recurrence, add_days, day_number};
use super::workspaces::{WORKSPACE_COLORS, workspace_exists};
use super::{Error, Result};

/// The earliest a reminder can come: four weeks before the start.
pub const MAX_REMINDER_MINUTES: u32 = 4 * 7 * 24 * 60;

/// A calendar event, from its start date to its end date. Dates and times are
/// local wall-clock text (see the `0008_events` migration), so they read the
/// same in every time zone.
///
/// A repeating event is listed once per occurrence, each with the series' id
/// and that occurrence's dates; stored and returned by `get_event`, its dates
/// are the first occurrence's.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: i64,
    pub workspace_id: i64,
    pub title: String,
    /// YYYY-MM-DD.
    pub start_date: String,
    /// YYYY-MM-DD, never before the start date; the same day for a one-day event.
    pub end_date: String,
    /// HH:MM on the start date; `None` for an event of whole days.
    pub start_time: Option<String>,
    /// HH:MM on the end date, never before the start; only set with a start time.
    pub end_time: Option<String>,
    pub notes: String,
    /// A `WORKSPACE_COLORS` key; `None` uses the accent color.
    pub color: Option<String>,
    /// How it repeats; `None` for an event that takes place once.
    pub recurrence: Option<Recurrence>,
    /// Minutes before the start the app reminds of it (from 09:00 on the
    /// first day for a whole-day event); `None` for no reminder.
    pub reminder: Option<u32>,
    /// In a private workspace with the vault locked: the title and notes are
    /// not known, and left empty.
    pub locked: bool,
}

/// Which occurrences of a repeating event a change or a deletion is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    /// The whole series.
    All,
    /// The occurrence and every one after it.
    Following,
    /// Only the occurrence.
    Single,
}

/// An occurrence of a repeating event (its start date, as listed) and which
/// occurrences a change is for.
#[derive(Debug, Clone, Copy)]
pub struct Target<'a> {
    pub date: &'a str,
    pub scope: Scope,
}

/// What the user edits in an event; the same for creating and updating.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventFields {
    pub title: String,
    pub start_date: String,
    /// Empty or missing means the start date.
    #[serde(default)]
    pub end_date: Option<String>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    #[serde(default)]
    pub notes: String,
    pub color: Option<String>,
    #[serde(default)]
    pub recurrence: Option<Recurrence>,
    #[serde(default)]
    pub reminder: Option<u32>,
}

/// `EventFields` once checked: every value is in its stored form.
struct Normalized {
    title: String,
    start_date: String,
    end_date: String,
    start_time: Option<String>,
    end_time: Option<String>,
    notes: String,
    color: Option<String>,
    recurrence: Option<Recurrence>,
    reminder: Option<u32>,
}

impl Normalized {
    fn rrule(&self) -> Option<String> {
        self.recurrence
            .as_ref()
            .map(|rule| rule.to_rrule_in(month_of(&self.start_date)))
    }
}

/// The month (1 to 12) of a valid YYYY-MM-DD day.
fn month_of(date: &str) -> u32 {
    date[5..7].parse().unwrap_or(1)
}

const COLUMNS: &str = "id, workspace_id, \
     COALESCE(reveal(sealed, title, 'event:' || id || ':title'), ''), \
     start_date, end_date, start_time, end_time, \
     COALESCE(reveal(sealed, notes, 'event:' || id || ':notes'), ''), color, recurrence, \
     reminder, sealed AND NOT vault_open()";

fn from_row(row: &Row) -> rusqlite::Result<Event> {
    Ok(Event {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        title: row.get(2)?,
        start_date: row.get(3)?,
        end_date: row.get(4)?,
        start_time: row.get(5)?,
        end_time: row.get(6)?,
        notes: row.get(7)?,
        color: row.get(8)?,
        recurrence: row
            .get::<_, Option<String>>(9)?
            .as_deref()
            .and_then(Recurrence::from_rrule),
        reminder: row.get(10)?,
        locked: row.get(11)?,
    })
}

fn digits(text: &str) -> Option<u32> {
    if text.is_empty() || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    text.parse().ok()
}

/// Whether `date` is a real calendar day written as YYYY-MM-DD.
fn is_valid_date(date: &str) -> bool {
    let parts: Vec<&str> = date.split('-').collect();
    let [year, month, day] = parts[..] else {
        return false;
    };
    if year.len() != 4 || month.len() != 2 || day.len() != 2 {
        return false;
    }
    let (Some(year), Some(month), Some(day)) = (digits(year), digits(month), digits(day)) else {
        return false;
    };
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=days_in_month).contains(&day)
}

/// Whether `time` is a time of day written as HH:MM (24 hours).
fn is_valid_time(time: &str) -> bool {
    let Some((hour, minute)) = time.split_once(':') else {
        return false;
    };
    hour.len() == 2
        && minute.len() == 2
        && digits(hour).is_some_and(|h| h < 24)
        && digits(minute).is_some_and(|m| m < 60)
}

/// Trims the fields and checks them. An empty end date means the start date;
/// an empty time or color means none.
fn normalize(fields: &EventFields) -> Result<Normalized> {
    let none_if_empty = |value: &Option<String>| {
        value
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string)
    };
    let start_date = fields.start_date.trim().to_string();
    let end_date = none_if_empty(&fields.end_date).unwrap_or_else(|| start_date.clone());
    let start_time = none_if_empty(&fields.start_time);
    let end_time = none_if_empty(&fields.end_time);
    let color = none_if_empty(&fields.color);
    if !is_valid_date(&start_date)
        || !is_valid_date(&end_date)
        || start_time.as_deref().is_some_and(|t| !is_valid_time(t))
        || end_time.as_deref().is_some_and(|t| !is_valid_time(t))
    {
        return Err(Error::InvalidEventDate);
    }
    // YYYY-MM-DD and HH:MM sort like the days and times they hold.
    if end_date < start_date {
        return Err(Error::InvalidEventDate);
    }
    match (&start_time, &end_time) {
        (None, Some(_)) => return Err(Error::InvalidEventDate),
        (Some(start), Some(end)) if end_date == start_date && end < start => {
            return Err(Error::InvalidEventDate);
        }
        _ => {}
    }
    if color
        .as_deref()
        .is_some_and(|c| !WORKSPACE_COLORS.contains(&c))
    {
        return Err(Error::InvalidColor);
    }
    if fields.reminder.is_some_and(|m| m > MAX_REMINDER_MINUTES) {
        return Err(Error::InvalidReminder);
    }
    let recurrence = fields
        .recurrence
        .as_ref()
        .map(|rule| rule.normalized(&start_date, is_valid_date))
        .transpose()?;
    Ok(Normalized {
        recurrence,
        title: fields.title.trim().to_string(),
        start_date,
        end_date,
        start_time,
        end_time,
        notes: fields.notes.trim_end().to_string(),
        color,
        reminder: fields.reminder,
    })
}

/// A workspace's events that take place on any day from `from` to `to` (both
/// YYYY-MM-DD, inclusive), including those that start before or end after; a
/// repeating event once per occurrence in the range. In start order: by start
/// date, whole-day events first, then by start time.
pub fn list_events(
    conn: &Connection,
    workspace_id: i64,
    from: &str,
    to: &str,
) -> Result<Vec<Event>> {
    if !is_valid_date(from) || !is_valid_date(to) {
        return Err(Error::InvalidEventDate);
    }
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM events
         WHERE workspace_id = ?1 AND start_date <= ?3
           AND (end_date >= ?2 OR recurrence IS NOT NULL)"
    ))?;
    let stored = stmt
        .query_map(params![workspace_id, from, to], from_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut events = Vec::new();
    for event in stored {
        let Some(rule) = event.recurrence.clone() else {
            events.push(event);
            continue;
        };
        let length = day_number(&event.end_date) - day_number(&event.start_date);
        let skipped = exceptions(conn, event.id)?;
        for day in rule.days(&event.start_date, to) {
            let end = add_days(&day, length);
            if end.as_str() < from || skipped.contains(&day) {
                continue;
            }
            events.push(Event {
                start_date: day,
                end_date: end,
                ..event.clone()
            });
        }
    }
    events.sort_by(|a, b| {
        (&a.start_date, a.start_time.is_some(), &a.start_time)
            .cmp(&(&b.start_date, b.start_time.is_some(), &b.start_time))
            .then_with(|| b.end_date.cmp(&a.end_date))
            .then_with(|| a.id.cmp(&b.id))
    });
    Ok(events)
}

/// The days a repeating event skips.
fn exceptions(conn: &Connection, id: i64) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare("SELECT date FROM event_exceptions WHERE event_id = ?1")?;
    let days = stmt
        .query_map([id], |row| row.get(0))?
        .collect::<rusqlite::Result<HashSet<String>>>()?;
    Ok(days)
}

pub fn get_event(conn: &Connection, id: i64) -> Result<Event> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM events WHERE id = ?1"),
        [id],
        from_row,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Error::EventNotFound,
        other => other.into(),
    })
}

pub fn create_event(conn: &Connection, workspace_id: i64, fields: &EventFields) -> Result<Event> {
    let f = normalize(fields)?;
    if !workspace_exists(conn, workspace_id)? {
        return Err(Error::WorkspaceNotFound);
    }
    insert(conn, workspace_id, &f)
}

/// Changes an event. For a repeating one, `target` says which occurrences:
/// `fields` then hold the occurrence's new dates, and changing the whole
/// series moves it by as many days as the occurrence moved. Returns the event
/// as stored: the series, or the new event an occurrence became.
pub fn update_event(
    conn: &mut Connection,
    id: i64,
    fields: &EventFields,
    target: Option<Target>,
) -> Result<Event> {
    let f = normalize(fields)?;
    let tx = conn.transaction()?;
    let series = get_event(&tx, id)?;
    let updated = match (&series.recurrence, target) {
        (Some(rule), Some(target)) if target.scope != Scope::All => {
            check_occurrence(&tx, &series, rule, target.date)?;
            if target.scope == Scope::Single {
                skip(&tx, id, target.date)?;
                // The occurrence leaves the series as an event of its own.
                insert(
                    &tx,
                    series.workspace_id,
                    &Normalized {
                        recurrence: None,
                        ..f
                    },
                )?
            } else if target.date == series.start_date {
                let shift = day_number(&f.start_date) - day_number(target.date);
                update_series(&tx, &series, &f, shift)?
            } else {
                let before = end_before(&tx, &series, rule, target.date)?;
                let mut f = f;
                // Unchanged and counted: the new series takes the occurrences left.
                if let (Some(new), Some(count)) = (&mut f.recurrence, rule.count)
                    && new == rule
                {
                    new.count = Some(count.saturating_sub(before).max(1));
                }
                insert(&tx, series.workspace_id, &f)?
            }
        }
        (Some(_), Some(target)) => {
            let shift = day_number(&f.start_date) - day_number(target.date);
            update_series(&tx, &series, &f, shift)?
        }
        _ => update_series(&tx, &series, &f, 0)?,
    };
    tx.commit()?;
    Ok(updated)
}

/// Deletes an event for good; for a repeating one, `target` says which
/// occurrences.
pub fn delete_event(conn: &mut Connection, id: i64, target: Option<Target>) -> Result<()> {
    let tx = conn.transaction()?;
    let series = get_event(&tx, id)?;
    match (&series.recurrence, target) {
        (Some(rule), Some(target))
            if target.scope != Scope::All
                && !(target.scope == Scope::Following && target.date == series.start_date) =>
        {
            check_occurrence(&tx, &series, rule, target.date)?;
            if target.scope == Scope::Single {
                skip(&tx, id, target.date)?;
            } else {
                end_before(&tx, &series, rule, target.date)?;
            }
        }
        _ => {
            tx.execute("DELETE FROM events WHERE id = ?1", [id])?;
        }
    }
    tx.commit()?;
    Ok(())
}

fn insert(conn: &Connection, workspace_id: i64, f: &Normalized) -> Result<Event> {
    conn.execute(
        "INSERT INTO events
             (workspace_id, start_date, end_date, start_time, end_time, color,
              recurrence, reminder, sealed)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                 (SELECT private FROM workspaces WHERE id = ?1))",
        params![
            workspace_id,
            f.start_date,
            f.end_date,
            f.start_time,
            f.end_time,
            f.color,
            f.rrule(),
            f.reminder
        ],
    )?;
    let id = conn.last_insert_rowid();
    // Encrypted text is bound to its event, so the id comes first.
    let filled = conn.execute(
        "UPDATE events
         SET title = protect(sealed, ?2, 'event:' || id || ':title'),
             notes = protect(sealed, ?3, 'event:' || id || ':notes')
         WHERE id = ?1",
        params![id, f.title, f.notes],
    );
    if let Err(e) = filled {
        // Locked: outside a transaction, the empty event would stay.
        conn.execute("DELETE FROM events WHERE id = ?1", [id])?;
        return Err(e.into());
    }
    get_event(conn, id)
}

/// Saves `f` over a series (or a one-time event), moving its start by
/// `shift` days from where it was and keeping the length `f` gives. The
/// skipped days move along, or go if it no longer repeats.
fn update_series(conn: &Connection, series: &Event, f: &Normalized, shift: i64) -> Result<Event> {
    let (start, end) = if series.recurrence.is_some() {
        let start = add_days(&series.start_date, shift);
        let length = day_number(&f.end_date) - day_number(&f.start_date);
        let end = add_days(&start, length);
        (start, end)
    } else {
        (f.start_date.clone(), f.end_date.clone())
    };
    // The rule was checked against the occurrence's date; check it again.
    let recurrence = f
        .recurrence
        .as_ref()
        .map(|rule| rule.normalized(&start, is_valid_date))
        .transpose()?;
    conn.execute(
        "UPDATE events
         SET title = protect(sealed, ?2, 'event:' || id || ':title'), start_date = ?3, end_date = ?4, start_time = ?5, end_time = ?6,
             notes = protect(sealed, ?7, 'event:' || id || ':notes'), color = ?8, recurrence = ?9, reminder = ?10,
             updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
         WHERE id = ?1",
        params![
            series.id,
            f.title,
            start,
            end,
            f.start_time,
            f.end_time,
            f.notes,
            f.color,
            recurrence
                .as_ref()
                .map(|rule| rule.to_rrule_in(month_of(&start))),
            f.reminder
        ],
    )?;
    if recurrence.is_none() {
        conn.execute(
            "DELETE FROM event_exceptions WHERE event_id = ?1",
            [series.id],
        )?;
    } else if shift != 0 {
        for day in exceptions(conn, series.id)? {
            conn.execute(
                "UPDATE event_exceptions SET date = ?3 WHERE event_id = ?1 AND date = ?2",
                params![series.id, day, add_days(&day, shift)],
            )?;
        }
    }
    get_event(conn, series.id)
}

/// Fails unless `date` is a day the series takes place on.
fn check_occurrence(
    conn: &Connection,
    series: &Event,
    rule: &Recurrence,
    date: &str,
) -> Result<()> {
    if !is_valid_date(date)
        || !rule
            .days(&series.start_date, date)
            .last()
            .is_some_and(|d| d == date)
        || exceptions(conn, series.id)?.contains(date)
    {
        return Err(Error::EventNotFound);
    }
    Ok(())
}

fn skip(conn: &Connection, id: i64, date: &str) -> Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO event_exceptions (event_id, date) VALUES (?1, ?2)",
        params![id, date],
    )?;
    Ok(())
}

/// Ends a series just before `date` (a later occurrence) and returns how
/// many times it took place until then.
fn end_before(conn: &Connection, series: &Event, rule: &Recurrence, date: &str) -> Result<u32> {
    let before = rule.days(&series.start_date, &add_days(date, -1)).len() as u32;
    let mut ended = rule.clone();
    if ended.count.is_some() {
        ended.count = Some(before);
    } else {
        ended.until = Some(add_days(date, -1));
    }
    conn.execute(
        "UPDATE events SET recurrence = ?2,
             updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
         WHERE id = ?1",
        params![series.id, ended.to_rrule_in(month_of(&series.start_date))],
    )?;
    conn.execute(
        "DELETE FROM event_exceptions WHERE event_id = ?1 AND date >= ?2",
        params![series.id, date],
    )?;
    Ok(before)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::workspaces::{create_workspace, delete_workspace, trash_workspace};

    /// A one-day event, optionally at a time.
    fn fields(title: &str, date: &str, start: Option<&str>, end: Option<&str>) -> EventFields {
        EventFields {
            title: title.to_string(),
            start_date: date.to_string(),
            start_time: start.map(str::to_string),
            end_time: end.map(str::to_string),
            ..EventFields::default()
        }
    }

    /// An event of whole days, from `start` to `end`.
    fn days(title: &str, start: &str, end: &str) -> EventFields {
        EventFields {
            end_date: Some(end.to_string()),
            ..fields(title, start, None, None)
        }
    }

    fn titles(events: Vec<Event>) -> Vec<String> {
        events.into_iter().map(|e| e.title).collect()
    }

    /// Each listed occurrence as "title start".
    fn occurrences(conn: &Connection, from: &str, to: &str) -> Vec<String> {
        list_events(conn, 1, from, to)
            .unwrap()
            .into_iter()
            .map(|e| format!("{} {}", e.title, e.start_date))
            .collect()
    }

    /// A weekly event on its start date's weekday.
    fn weekly(title: &str, start: &str, count: Option<u32>) -> EventFields {
        EventFields {
            recurrence: Some(Recurrence {
                frequency: super::super::recurrence::Frequency::Weekly,
                interval: 1,
                weekdays: Vec::new(),
                until: None,
                count,
                position: None,
            }),
            ..fields(title, start, Some("09:00"), Some("10:00"))
        }
    }

    fn at(date: &str, scope: Scope) -> Option<Target<'_>> {
        Some(Target { date, scope })
    }

    #[test]
    fn repeating_events_are_listed_once_per_occurrence() {
        let conn = open_in_memory().unwrap();
        let event = create_event(&conn, 1, &weekly("Aula", "2026-12-03", None)).unwrap();
        assert_eq!(event.recurrence.as_ref().unwrap().weekdays, vec![4]);
        create_event(
            &conn,
            1,
            &fields("Dentista", "2026-12-10", Some("08:00"), None),
        )
        .unwrap();
        assert_eq!(
            occurrences(&conn, "2026-12-01", "2026-12-17"),
            [
                "Aula 2026-12-03",
                "Dentista 2026-12-10",
                "Aula 2026-12-10",
                "Aula 2026-12-17"
            ]
        );
        // Before it starts, nothing.
        assert!(occurrences(&conn, "2026-11-01", "2026-11-30").is_empty());
        // A multi-day occurrence that began before the range still shows.
        let mut trip = days("Viagem", "2026-01-30", "2026-02-02");
        trip.recurrence = Some(Recurrence {
            frequency: super::super::recurrence::Frequency::Yearly,
            interval: 1,
            weekdays: Vec::new(),
            until: None,
            count: None,
            position: None,
        });
        create_event(&conn, 1, &trip).unwrap();
        assert_eq!(
            occurrences(&conn, "2027-02-01", "2027-02-01"),
            ["Viagem 2027-01-30"]
        );
    }

    #[test]
    fn one_occurrence_can_be_deleted_or_moved_out() {
        let mut conn = open_in_memory().unwrap();
        let event = create_event(&conn, 1, &weekly("Aula", "2026-12-03", None)).unwrap();
        delete_event(&mut conn, event.id, at("2026-12-10", Scope::Single)).unwrap();
        let mut moved = fields("Aula extra", "2026-12-18", Some("09:00"), None);
        moved.recurrence = weekly("x", "2026-12-03", None).recurrence;
        let single =
            update_event(&mut conn, event.id, &moved, at("2026-12-17", Scope::Single)).unwrap();
        assert_ne!(single.id, event.id);
        assert_eq!(
            single.recurrence, None,
            "a single occurrence stops repeating"
        );
        assert_eq!(
            occurrences(&conn, "2026-12-01", "2026-12-24"),
            [
                "Aula 2026-12-03",
                "Aula extra 2026-12-18",
                "Aula 2026-12-24"
            ]
        );
        // A day the series does not take place on is not an occurrence.
        assert!(matches!(
            delete_event(&mut conn, event.id, at("2026-12-05", Scope::Single)),
            Err(Error::EventNotFound)
        ));
        assert!(matches!(
            delete_event(&mut conn, event.id, at("2026-12-10", Scope::Single)),
            Err(Error::EventNotFound)
        ));
    }

    #[test]
    fn following_occurrences_split_the_series() {
        let mut conn = open_in_memory().unwrap();
        let event = create_event(&conn, 1, &weekly("Aula", "2026-12-03", Some(5))).unwrap();
        let mut later = weekly("Aula nova", "2026-12-17", Some(5));
        later.start_time = Some("18:00".into());
        later.end_time = None;
        let second = update_event(
            &mut conn,
            event.id,
            &later,
            at("2026-12-17", Scope::Following),
        )
        .unwrap();
        // The first series took place twice; the new one takes the three left.
        assert_eq!(
            get_event(&conn, event.id)
                .unwrap()
                .recurrence
                .unwrap()
                .count,
            Some(2)
        );
        assert_eq!(second.recurrence.unwrap().count, Some(3));
        assert_eq!(
            occurrences(&conn, "2026-12-01", "2027-01-31"),
            [
                "Aula 2026-12-03",
                "Aula 2026-12-10",
                "Aula nova 2026-12-17",
                "Aula nova 2026-12-24",
                "Aula nova 2026-12-31"
            ]
        );
        // Deleting from an occurrence on ends the series there.
        delete_event(&mut conn, second.id, at("2026-12-24", Scope::Following)).unwrap();
        assert_eq!(
            occurrences(&conn, "2026-12-15", "2027-01-31"),
            ["Aula nova 2026-12-17"]
        );
        // From the first occurrence on, it is the whole series.
        delete_event(&mut conn, event.id, at("2026-12-03", Scope::Following)).unwrap();
        assert!(matches!(
            get_event(&conn, event.id),
            Err(Error::EventNotFound)
        ));
    }

    #[test]
    fn changing_all_moves_the_series_by_the_occurrence_shift() {
        let mut conn = open_in_memory().unwrap();
        let mut daily = fields("Remédio", "2026-12-01", None, None);
        daily.recurrence = Some(Recurrence {
            frequency: super::super::recurrence::Frequency::Daily,
            interval: 2,
            weekdays: Vec::new(),
            until: None,
            count: None,
            position: None,
        });
        let event = create_event(&conn, 1, &daily).unwrap();
        delete_event(&mut conn, event.id, at("2026-12-05", Scope::Single)).unwrap();
        // The occurrence of the 3rd moves to the 4th: the series and its skipped day move too.
        let mut changed = daily.clone();
        changed.start_date = "2026-12-04".into();
        let updated =
            update_event(&mut conn, event.id, &changed, at("2026-12-03", Scope::All)).unwrap();
        assert_eq!(updated.start_date, "2026-12-02");
        assert_eq!(
            occurrences(&conn, "2026-12-01", "2026-12-08"),
            [
                "Remédio 2026-12-02",
                "Remédio 2026-12-04",
                "Remédio 2026-12-08"
            ]
        );
        // Stopping the repetition leaves the first occurrence.
        changed.recurrence = None;
        changed.start_date = "2026-12-02".into();
        update_event(&mut conn, event.id, &changed, at("2026-12-02", Scope::All)).unwrap();
        assert_eq!(
            occurrences(&conn, "2026-12-01", "2026-12-31"),
            ["Remédio 2026-12-02"]
        );
    }

    #[test]
    fn dates_and_times_are_validated() {
        assert!(is_valid_date("2026-12-02"));
        assert!(is_valid_date("2024-02-29"));
        assert!(!is_valid_date("2026-02-29"));
        assert!(!is_valid_date("2026-13-01"));
        assert!(!is_valid_date("2026-1-01"));
        assert!(!is_valid_date("2026-12-02T10:00"));
        assert!(!is_valid_date("+026-12-02"));
        assert!(is_valid_time("00:00"));
        assert!(is_valid_time("23:59"));
        assert!(!is_valid_time("24:00"));
        assert!(!is_valid_time("9:30"));
    }

    #[test]
    fn create_trims_and_fills_in_defaults() {
        let conn = open_in_memory().unwrap();
        let mut input = fields("  Dentista ", "2026-12-02", Some("09:30"), Some(""));
        input.end_date = Some(" ".to_string());
        input.color = Some(" ".to_string());
        input.notes = "Levar exames\n\n".to_string();
        let event = create_event(&conn, 1, &input).unwrap();
        assert_eq!(event.title, "Dentista");
        assert_eq!(event.end_date, "2026-12-02");
        assert_eq!(event.start_time.as_deref(), Some("09:30"));
        assert_eq!(event.end_time, None);
        assert_eq!(event.color, None);
        assert_eq!(event.notes, "Levar exames");
        assert_eq!(get_event(&conn, event.id).unwrap(), event);
    }

    #[test]
    fn an_event_can_end_on_a_later_day() {
        let conn = open_in_memory().unwrap();
        let trip = create_event(&conn, 1, &days("Viagem", "2026-12-20", "2026-12-27")).unwrap();
        assert_eq!(
            (trip.start_date.as_str(), trip.end_date.as_str()),
            ("2026-12-20", "2026-12-27")
        );

        // Overnight: the end time is on the next day, so it may be earlier.
        let mut party = fields("Réveillon", "2026-12-31", Some("22:00"), Some("02:00"));
        party.end_date = Some("2027-01-01".to_string());
        let party = create_event(&conn, 1, &party).unwrap();
        assert_eq!(party.end_time.as_deref(), Some("02:00"));
    }

    #[test]
    fn invalid_events_are_rejected() {
        let conn = open_in_memory().unwrap();
        let invalid = [
            fields("x", "2026-02-30", None, None),
            fields("x", "2026-12-02", Some("25:00"), None),
            fields("x", "2026-12-02", None, Some("10:00")),
            fields("x", "2026-12-02", Some("10:00"), Some("09:00")),
            days("x", "2026-12-02", "2026-12-01"),
            days("x", "2026-12-02", "2026-12-32"),
        ];
        for input in &invalid {
            assert!(matches!(
                create_event(&conn, 1, input),
                Err(Error::InvalidEventDate)
            ));
        }
        let mut colored = fields("x", "2026-12-02", None, None);
        colored.color = Some("#ff0000".to_string());
        assert!(matches!(
            create_event(&conn, 1, &colored),
            Err(Error::InvalidColor)
        ));
        assert!(matches!(
            create_event(&conn, 99, &fields("x", "2026-12-02", None, None)),
            Err(Error::WorkspaceNotFound)
        ));
    }

    #[test]
    fn list_returns_events_overlapping_the_range_in_start_order() {
        let conn = open_in_memory().unwrap();
        let other = create_workspace(&conn, "Trabalho").unwrap();
        create_event(
            &conn,
            1,
            &fields("Tarde", "2026-12-02", Some("15:00"), None),
        )
        .unwrap();
        create_event(
            &conn,
            1,
            &fields("Manhã", "2026-12-02", Some("08:00"), None),
        )
        .unwrap();
        create_event(&conn, 1, &fields("Feriado", "2026-12-02", None, None)).unwrap();
        create_event(&conn, 1, &days("Férias", "2026-11-28", "2026-12-03")).unwrap();
        create_event(&conn, 1, &days("Viagem", "2026-12-30", "2027-01-04")).unwrap();
        create_event(&conn, 1, &days("Antes", "2026-11-20", "2026-11-30")).unwrap();
        create_event(&conn, 1, &fields("Depois", "2027-01-01", None, None)).unwrap();
        create_event(&conn, other.id, &fields("Outro", "2026-12-02", None, None)).unwrap();

        let december = list_events(&conn, 1, "2026-12-01", "2026-12-31").unwrap();
        assert_eq!(
            titles(december),
            ["Férias", "Feriado", "Manhã", "Tarde", "Viagem"]
        );
        // A single day inside a longer event finds it.
        let one_day = list_events(&conn, 1, "2027-01-03", "2027-01-03").unwrap();
        assert_eq!(titles(one_day), ["Viagem"]);
        assert!(matches!(
            list_events(&conn, 1, "2026-12", "2026-12-31"),
            Err(Error::InvalidEventDate)
        ));
    }

    #[test]
    fn update_and_delete() {
        let mut conn = open_in_memory().unwrap();
        let event = create_event(&conn, 1, &fields("Reunião", "2026-12-02", None, None)).unwrap();
        let mut changed = fields("Congresso", "2026-12-03", Some("10:00"), Some("18:00"));
        changed.end_date = Some("2026-12-05".to_string());
        changed.color = Some("green".to_string());
        let updated = update_event(&mut conn, event.id, &changed, None).unwrap();
        assert_eq!(updated.title, "Congresso");
        assert_eq!(updated.start_date, "2026-12-03");
        assert_eq!(updated.end_date, "2026-12-05");
        assert_eq!(updated.end_time.as_deref(), Some("18:00"));
        assert_eq!(updated.color.as_deref(), Some("green"));

        delete_event(&mut conn, event.id, None).unwrap();
        assert!(matches!(
            get_event(&conn, event.id),
            Err(Error::EventNotFound)
        ));
        assert!(matches!(
            delete_event(&mut conn, event.id, None),
            Err(Error::EventNotFound)
        ));
        assert!(matches!(
            update_event(&mut conn, event.id, &changed, None),
            Err(Error::EventNotFound)
        ));
    }

    #[test]
    fn deleting_a_workspace_deletes_its_events() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        let event = create_event(&conn, work.id, &fields("x", "2026-12-02", None, None)).unwrap();
        trash_workspace(&mut conn, work.id).unwrap();
        delete_workspace(&mut conn, work.id).unwrap();
        assert!(matches!(
            get_event(&conn, event.id),
            Err(Error::EventNotFound)
        ));
    }

    #[test]
    fn keeps_reminders_and_their_occurrences() {
        let mut conn = open_in_memory().unwrap();
        let mut call = fields("Ligação", "2026-12-10", Some("14:00"), None);
        call.reminder = Some(10);
        let event = create_event(&conn, 1, &call).unwrap();
        assert_eq!(event.reminder, Some(10));
        call.reminder = None;
        assert_eq!(
            update_event(&mut conn, event.id, &call, None)
                .unwrap()
                .reminder,
            None
        );

        // Each occurrence of a repeating event has the series' reminder, and
        // one taken out of the series keeps it.
        let mut class = weekly("Aula", "2026-12-03", None);
        class.reminder = Some(30);
        let series = create_event(&conn, 1, &class).unwrap();
        let listed = list_events(&conn, 1, "2026-12-01", "2026-12-17").unwrap();
        assert!(
            listed
                .iter()
                .filter(|e| e.id == series.id)
                .all(|e| e.reminder == Some(30))
        );
        let moved = update_event(
            &mut conn,
            series.id,
            &EventFields {
                start_date: "2026-12-10".into(),
                ..class.clone()
            },
            at("2026-12-10", Scope::Single),
        )
        .unwrap();
        assert_eq!(moved.reminder, Some(30));

        call.reminder = Some(MAX_REMINDER_MINUTES + 1);
        assert!(matches!(
            create_event(&conn, 1, &call),
            Err(Error::InvalidReminder)
        ));
        call.reminder = Some(MAX_REMINDER_MINUTES);
        assert!(create_event(&conn, 1, &call).is_ok());
    }
}
