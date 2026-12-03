//! Repeating events: a rule (a subset of iCalendar's RRULE, so it can go to
//! and come from `.ics` files) and the days it gives. Days are YYYY-MM-DD
//! text, as the events store them; the math works on day numbers.

use serde::{Deserialize, Serialize};

use super::{Error, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Frequency {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

/// How an event repeats, from its start date on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recurrence {
    pub frequency: Frequency,
    /// Every how many days, weeks, months or years.
    #[serde(default = "one")]
    pub interval: u32,
    /// Weekly only: the days of the week, 0 Sunday … 6 Saturday. Empty means
    /// the start date's day; saved rules always list them.
    #[serde(default)]
    pub weekdays: Vec<u8>,
    /// Last day it can take place on, YYYY-MM-DD (inclusive).
    #[serde(default)]
    pub until: Option<String>,
    /// How many times it takes place in all, counting skipped ones.
    #[serde(default)]
    pub count: Option<u32>,
    /// Monthly or yearly only: on the start date's weekday in this week of
    /// the month (1 to 4, or -1 for the last) instead of on the same day of
    /// the month, e.g. the 2nd Tuesday. RRULE's `BYDAY=2TU`.
    #[serde(default)]
    pub position: Option<i8>,
}

fn one() -> u32 {
    1
}

const MAX_INTERVAL: u32 = 999;
const MAX_COUNT: u32 = 9999;
/// Steps the expansion takes at most, so a rule can never loop for long.
const MAX_STEPS: u32 = 200_000;
const RRULE_DAYS: [&str; 7] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

// --- Day numbers -----------------------------------------------------------

/// Days since 1970-01-01 of a valid YYYY-MM-DD day (Howard Hinnant's
/// days_from_civil).
pub fn day_number(date: &str) -> i64 {
    let year: i64 = date[0..4].parse().unwrap_or(1970);
    let month: i64 = date[5..7].parse().unwrap_or(1);
    let day: i64 = date[8..10].parse().unwrap_or(1);
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The YYYY-MM-DD day of a day number (civil_from_days).
pub fn date_of(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// 0 Sunday … 6 Saturday.
fn weekday(days: i64) -> u8 {
    // 1970-01-01 was a Thursday.
    (days + 4).rem_euclid(7) as u8
}

pub fn add_days(date: &str, count: i64) -> String {
    date_of(day_number(date) + count)
}

fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        _ => 28,
    }
}

/// The day number of a weekday (0 Sunday … 6 Saturday) in a month: the
/// `position`th one (1 to 4), or the last for -1.
fn nth_weekday(year: i64, month: i64, wanted: u8, position: i8) -> i64 {
    if position < 0 {
        let last = day_number(&format!(
            "{year:04}-{month:02}-{:02}",
            days_in_month(year, month)
        ));
        last - i64::from((weekday(last) + 7 - wanted) % 7)
    } else {
        let first = day_number(&format!("{year:04}-{month:02}-01"));
        first + i64::from((wanted + 7 - weekday(first)) % 7) + 7 * (i64::from(position) - 1)
    }
}

// --- The rule ---------------------------------------------------------------

impl Recurrence {
    /// Checks the rule for an event starting on `start` and fills in the
    /// weekly days. `is_valid_date` checks the `until` day.
    pub fn normalized(&self, start: &str, is_valid_date: impl Fn(&str) -> bool) -> Result<Self> {
        let mut rule = self.clone();
        if !(1..=MAX_INTERVAL).contains(&rule.interval)
            || rule.count.is_some_and(|c| !(1..=MAX_COUNT).contains(&c))
            || (rule.count.is_some() && rule.until.is_some())
            || rule.weekdays.iter().any(|&d| d > 6)
            || rule.position.is_some_and(|p| !matches!(p, 1..=4 | -1))
            || (rule.position.is_some()
                && !matches!(rule.frequency, Frequency::Monthly | Frequency::Yearly))
        {
            return Err(Error::InvalidRecurrence);
        }
        rule.until = rule
            .until
            .as_deref()
            .map(str::trim)
            .filter(|u| !u.is_empty())
            .map(str::to_string);
        if let Some(until) = &rule.until
            && (!is_valid_date(until) || until.as_str() < start)
        {
            return Err(Error::InvalidRecurrence);
        }
        if rule.frequency == Frequency::Weekly {
            if rule.weekdays.is_empty() {
                rule.weekdays.push(weekday(day_number(start)));
            }
            rule.weekdays.sort_unstable();
            rule.weekdays.dedup();
        } else if rule.position.is_some() {
            // The weekday is always the start date's.
            rule.weekdays = vec![weekday(day_number(start))];
        } else {
            rule.weekdays.clear();
        }
        Ok(rule)
    }

    /// The rule as an RRULE value, e.g. `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE`.
    /// A yearly rule on a weekday also names its month, which comes from the
    /// start date (`month`, 1 to 12).
    pub fn to_rrule_in(&self, month: u32) -> String {
        let rule = self.to_rrule();
        if self.frequency == Frequency::Yearly && self.position.is_some() {
            return rule.replacen(";BYDAY=", &format!(";BYMONTH={month};BYDAY="), 1);
        }
        rule
    }

    /// The rule as an RRULE value, without the month of a yearly weekday rule.
    pub fn to_rrule(&self) -> String {
        let frequency = match self.frequency {
            Frequency::Daily => "DAILY",
            Frequency::Weekly => "WEEKLY",
            Frequency::Monthly => "MONTHLY",
            Frequency::Yearly => "YEARLY",
        };
        let mut parts = vec![format!("FREQ={frequency}")];
        if self.interval != 1 {
            parts.push(format!("INTERVAL={}", self.interval));
        }
        if !self.weekdays.is_empty() {
            let position = self.position.map(|p| p.to_string()).unwrap_or_default();
            let days: Vec<String> = self
                .weekdays
                .iter()
                .map(|&d| format!("{position}{}", RRULE_DAYS[d as usize]))
                .collect();
            parts.push(format!("BYDAY={}", days.join(",")));
        }
        if let Some(until) = &self.until {
            parts.push(format!("UNTIL={}", until.replace('-', "")));
        }
        if let Some(count) = self.count {
            parts.push(format!("COUNT={count}"));
        }
        parts.join(";")
    }

    /// Reads a rule written by `to_rrule`; `None` for anything else.
    pub fn from_rrule(text: &str) -> Option<Self> {
        let mut rule = Recurrence {
            frequency: Frequency::Daily,
            interval: 1,
            weekdays: Vec::new(),
            until: None,
            count: None,
            position: None,
        };
        let mut frequency = None;
        for part in text.split(';') {
            let (key, value) = part.split_once('=')?;
            match key {
                "FREQ" => {
                    frequency = Some(match value {
                        "DAILY" => Frequency::Daily,
                        "WEEKLY" => Frequency::Weekly,
                        "MONTHLY" => Frequency::Monthly,
                        "YEARLY" => Frequency::Yearly,
                        _ => return None,
                    });
                }
                "INTERVAL" => rule.interval = value.parse().ok()?,
                "BYDAY" => {
                    for day in value.split(',') {
                        // A position before the day: 2TU, -1FR.
                        let (position, name) = day.split_at(day.len().checked_sub(2)?);
                        if !position.is_empty() {
                            rule.position = Some(position.parse().ok()?);
                        }
                        rule.weekdays
                            .push(RRULE_DAYS.iter().position(|&d| d == name)? as u8);
                    }
                }
                // The month of a yearly weekday rule is the start date's.
                "BYMONTH" => {
                    value.parse::<u32>().ok().filter(|m| (1..=12).contains(m))?;
                }
                "UNTIL" if value.len() == 8 && value.bytes().all(|b| b.is_ascii_digit()) => {
                    rule.until = Some(format!(
                        "{}-{}-{}",
                        &value[0..4],
                        &value[4..6],
                        &value[6..8]
                    ));
                }
                "COUNT" => rule.count = Some(value.parse().ok()?),
                _ => return None,
            }
        }
        rule.frequency = frequency?;
        Some(rule)
    }

    /// The days an event starting on `start` takes place on, in order, up to
    /// `last` (inclusive), honoring `until` and `count`.
    pub fn days(&self, start: &str, last: &str) -> Vec<String> {
        let start_day = day_number(start);
        let mut last_day = day_number(last);
        if let Some(until) = &self.until {
            last_day = last_day.min(day_number(until));
        }
        let limit = self.count.unwrap_or(u32::MAX) as usize;
        let interval = i64::from(self.interval.max(1));
        let mut found = Vec::new();
        let push = |day: i64, found: &mut Vec<String>| -> bool {
            if day > last_day || found.len() >= limit {
                return false;
            }
            found.push(date_of(day));
            true
        };
        match self.frequency {
            Frequency::Daily => {
                for step in 0..i64::from(MAX_STEPS) {
                    if !push(start_day + step * interval, &mut found) {
                        break;
                    }
                }
            }
            Frequency::Weekly => {
                // Weeks start on Monday, as RRULE's WKST does by default.
                let monday = start_day - i64::from((weekday(start_day) + 6) % 7);
                let mut offsets: Vec<i64> = self
                    .weekdays
                    .iter()
                    .map(|&d| i64::from((d + 6) % 7))
                    .collect();
                if offsets.is_empty() {
                    offsets.push(i64::from((weekday(start_day) + 6) % 7));
                }
                offsets.sort_unstable();
                'weeks: for week in 0..i64::from(MAX_STEPS) {
                    for offset in &offsets {
                        let day = monday + week * interval * 7 + offset;
                        if day < start_day {
                            continue;
                        }
                        if !push(day, &mut found) {
                            break 'weeks;
                        }
                    }
                }
            }
            Frequency::Monthly | Frequency::Yearly => {
                let year: i64 = start[0..4].parse().unwrap_or(1970);
                let month: i64 = start[5..7].parse().unwrap_or(1);
                let day: i64 = start[8..10].parse().unwrap_or(1);
                let months = if self.frequency == Frequency::Monthly {
                    interval
                } else {
                    interval * 12
                };
                for step in 0..i64::from(MAX_STEPS) {
                    let index = (month - 1) + step * months;
                    let (y, m) = (year + index.div_euclid(12), index.rem_euclid(12) + 1);
                    if let (Some(position), Some(&wanted)) = (self.position, self.weekdays.first())
                    {
                        let day = nth_weekday(y, m, wanted, position);
                        if day < start_day {
                            continue;
                        }
                        if !push(day, &mut found) {
                            break;
                        }
                        continue;
                    }
                    // A month without that day (the 31st, February 29) is skipped.
                    if day > days_in_month(y, m) {
                        if day_number(&format!("{y:04}-{m:02}-01")) > last_day {
                            break;
                        }
                        continue;
                    }
                    if !push(day_number(&format!("{y:04}-{m:02}-{day:02}")), &mut found) {
                        break;
                    }
                }
            }
        }
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(frequency: Frequency, interval: u32) -> Recurrence {
        Recurrence {
            frequency,
            interval,
            weekdays: Vec::new(),
            until: None,
            count: None,
            position: None,
        }
    }

    #[test]
    fn day_numbers_round_trip() {
        assert_eq!(day_number("1970-01-01"), 0);
        assert_eq!(date_of(0), "1970-01-01");
        for date in [
            "1600-03-01",
            "2000-02-29",
            "2024-12-31",
            "2026-12-03",
            "2100-03-01",
        ] {
            assert_eq!(date_of(day_number(date)), date);
        }
        assert_eq!(weekday(day_number("2026-12-03")), 4); // a Thursday
        assert_eq!(add_days("2026-12-31", 1), "2027-01-01");
        assert_eq!(add_days("2024-03-01", -1), "2024-02-29");
    }

    #[test]
    fn daily_every_other_day_with_a_count() {
        let mut r = rule(Frequency::Daily, 2);
        r.count = Some(3);
        assert_eq!(
            r.days("2026-12-30", "2027-12-31"),
            ["2026-12-30", "2027-01-01", "2027-01-03"]
        );
    }

    #[test]
    fn weekly_on_chosen_days_every_two_weeks() {
        // Thursday 2026-12-03; Mondays and Thursdays, every other week.
        let mut r = rule(Frequency::Weekly, 2);
        r.weekdays = vec![1, 4];
        assert_eq!(
            r.days("2026-12-03", "2026-12-31"),
            [
                "2026-12-03",
                "2026-12-14",
                "2026-12-17",
                "2026-12-28",
                "2026-12-31"
            ]
        );
    }

    #[test]
    fn monthly_skips_months_without_the_day() {
        let r = rule(Frequency::Monthly, 1);
        assert_eq!(
            r.days("2026-01-31", "2026-06-30"),
            ["2026-01-31", "2026-03-31", "2026-05-31"]
        );
    }

    #[test]
    fn yearly_on_february_29_only_in_leap_years() {
        let r = rule(Frequency::Yearly, 1);
        assert_eq!(
            r.days("2024-02-29", "2032-12-31"),
            ["2024-02-29", "2028-02-29", "2032-02-29"]
        );
    }

    #[test]
    fn monthly_on_a_weekday_of_the_month() {
        let valid = |d: &str| d.len() == 10;
        // Tuesday 2026-12-08 is the 2nd Tuesday of December.
        let mut second = rule(Frequency::Monthly, 1);
        second.position = Some(2);
        let second = second.normalized("2026-12-08", valid).unwrap();
        assert_eq!(second.weekdays, vec![2]);
        assert_eq!(
            second.days("2026-12-08", "2027-03-31"),
            ["2026-12-08", "2027-01-12", "2027-02-09", "2027-03-09"]
        );
        // The last Friday, from Friday 2026-12-25.
        let mut last = rule(Frequency::Monthly, 1);
        last.position = Some(-1);
        let last = last.normalized("2026-12-25", valid).unwrap();
        assert_eq!(
            last.days("2026-12-25", "2027-03-31"),
            ["2026-12-25", "2027-01-29", "2027-02-26", "2027-03-26"]
        );
        assert_eq!(last.to_rrule(), "FREQ=MONTHLY;BYDAY=-1FR");
        assert_eq!(
            Recurrence::from_rrule("FREQ=MONTHLY;BYDAY=-1FR"),
            Some(last)
        );
    }

    #[test]
    fn yearly_on_a_weekday_of_a_month() {
        // Thanksgiving: the 4th Thursday of November.
        let mut thanksgiving = rule(Frequency::Yearly, 1);
        thanksgiving.position = Some(4);
        let thanksgiving = thanksgiving
            .normalized("2026-11-26", |d| d.len() == 10)
            .unwrap();
        assert_eq!(
            thanksgiving.days("2026-11-26", "2028-12-31"),
            ["2026-11-26", "2027-11-25", "2028-11-23"]
        );
        let rrule = thanksgiving.to_rrule_in(11);
        assert_eq!(rrule, "FREQ=YEARLY;BYMONTH=11;BYDAY=4TH");
        assert_eq!(Recurrence::from_rrule(&rrule), Some(thanksgiving));
    }

    #[test]
    fn a_position_is_only_for_monthly_and_yearly() {
        let valid = |d: &str| d.len() == 10;
        let mut weekly = rule(Frequency::Weekly, 1);
        weekly.position = Some(1);
        assert!(weekly.normalized("2026-12-03", valid).is_err());
        let mut fifth = rule(Frequency::Monthly, 1);
        fifth.position = Some(5);
        assert!(fifth.normalized("2026-12-31", valid).is_err());
    }

    #[test]
    fn until_is_inclusive() {
        let mut r = rule(Frequency::Daily, 1);
        r.until = Some("2026-12-05".into());
        assert_eq!(
            r.days("2026-12-03", "2027-01-01"),
            ["2026-12-03", "2026-12-04", "2026-12-05"]
        );
    }

    #[test]
    fn rrule_round_trips() {
        let mut r = rule(Frequency::Weekly, 2);
        r.weekdays = vec![1, 3];
        r.until = Some("2027-01-31".into());
        assert_eq!(
            r.to_rrule(),
            "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270131"
        );
        assert_eq!(Recurrence::from_rrule(&r.to_rrule()), Some(r));
        assert_eq!(Recurrence::from_rrule("FREQ=HOURLY"), None);
    }

    #[test]
    fn normalizing_checks_and_fills_in() {
        let valid = |d: &str| d.len() == 10;
        let weekly = rule(Frequency::Weekly, 1)
            .normalized("2026-12-03", valid)
            .unwrap();
        assert_eq!(weekly.weekdays, vec![4]);
        let mut both = rule(Frequency::Daily, 1);
        both.count = Some(2);
        both.until = Some("2027-01-01".into());
        assert!(both.normalized("2026-12-03", valid).is_err());
        let mut early = rule(Frequency::Daily, 1);
        early.until = Some("2026-12-01".into());
        assert!(early.normalized("2026-12-03", valid).is_err());
        assert!(
            rule(Frequency::Daily, 0)
                .normalized("2026-12-03", valid)
                .is_err()
        );
    }
}
