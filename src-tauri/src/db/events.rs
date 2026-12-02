use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};

use super::workspaces::{WORKSPACE_COLORS, workspace_exists};
use super::{Error, Result};

/// A calendar event, from its start date to its end date. Dates and times are
/// local wall-clock text (see the `0008_events` migration), so they read the
/// same in every time zone.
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
}

const COLUMNS: &str =
    "id, workspace_id, title, start_date, end_date, start_time, end_time, notes, color";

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
    Ok(Normalized {
        title: fields.title.trim().to_string(),
        start_date,
        end_date,
        start_time,
        end_time,
        notes: fields.notes.trim_end().to_string(),
        color,
    })
}

/// A workspace's events that take place on any day from `from` to `to` (both
/// YYYY-MM-DD, inclusive), including those that start before or end after.
/// In start order: by start date, whole-day events first, then by start time.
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
         WHERE workspace_id = ?1 AND start_date <= ?3 AND end_date >= ?2
         ORDER BY start_date, start_time IS NOT NULL, start_time, end_date DESC, id"
    ))?;
    let events = stmt
        .query_map(params![workspace_id, from, to], from_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(events)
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
    conn.execute(
        "INSERT INTO events
             (workspace_id, title, start_date, end_date, start_time, end_time, notes, color)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            workspace_id,
            f.title,
            f.start_date,
            f.end_date,
            f.start_time,
            f.end_time,
            f.notes,
            f.color
        ],
    )?;
    get_event(conn, conn.last_insert_rowid())
}

pub fn update_event(conn: &Connection, id: i64, fields: &EventFields) -> Result<Event> {
    let f = normalize(fields)?;
    let updated = conn.execute(
        "UPDATE events
         SET title = ?2, start_date = ?3, end_date = ?4, start_time = ?5, end_time = ?6,
             notes = ?7, color = ?8, updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
         WHERE id = ?1",
        params![
            id,
            f.title,
            f.start_date,
            f.end_date,
            f.start_time,
            f.end_time,
            f.notes,
            f.color
        ],
    )?;
    if updated == 0 {
        return Err(Error::EventNotFound);
    }
    get_event(conn, id)
}

pub fn delete_event(conn: &Connection, id: i64) -> Result<()> {
    if conn.execute("DELETE FROM events WHERE id = ?1", [id])? == 0 {
        return Err(Error::EventNotFound);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::workspaces::{create_workspace, delete_workspace};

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
        let conn = open_in_memory().unwrap();
        let event = create_event(&conn, 1, &fields("Reunião", "2026-12-02", None, None)).unwrap();
        let mut changed = fields("Congresso", "2026-12-03", Some("10:00"), Some("18:00"));
        changed.end_date = Some("2026-12-05".to_string());
        changed.color = Some("green".to_string());
        let updated = update_event(&conn, event.id, &changed).unwrap();
        assert_eq!(updated.title, "Congresso");
        assert_eq!(updated.start_date, "2026-12-03");
        assert_eq!(updated.end_date, "2026-12-05");
        assert_eq!(updated.end_time.as_deref(), Some("18:00"));
        assert_eq!(updated.color.as_deref(), Some("green"));

        delete_event(&conn, event.id).unwrap();
        assert!(matches!(
            get_event(&conn, event.id),
            Err(Error::EventNotFound)
        ));
        assert!(matches!(
            delete_event(&conn, event.id),
            Err(Error::EventNotFound)
        ));
        assert!(matches!(
            update_event(&conn, event.id, &changed),
            Err(Error::EventNotFound)
        ));
    }

    #[test]
    fn deleting_a_workspace_deletes_its_events() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        let event = create_event(&conn, work.id, &fields("x", "2026-12-02", None, None)).unwrap();
        delete_workspace(&mut conn, work.id).unwrap();
        assert!(matches!(
            get_event(&conn, event.id),
            Err(Error::EventNotFound)
        ));
    }
}
