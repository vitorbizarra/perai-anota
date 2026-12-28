// Calendar dates are local days written as YYYY-MM-DD, as the events store
// them, so a day never moves with the computer's time zone.

import { formatTime, getDateFormats } from "../dateFormats";
import { locale, t } from "../i18n";
import type { CalendarEvent } from "../api/events";
import { getWeekStart } from "./weekStartPreference";

const pad = (value: number) => String(value).padStart(2, "0");

/** 2026-12-02, from a local date. */
export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight of a YYYY-MM-DD day. */
export function parseIsoDate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

/** Days from one YYYY-MM-DD day to another (negative when it is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) / 86_400_000);
}

/** Moves a YYYY-MM-DD day by a number of days. */
export function addDays(iso: string, count: number): string {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + count);
  return toIsoDate(date);
}

/** Whether an event takes more than one day. */
export function isMultiDay(event: Pick<CalendarEvent, "startDate" | "endDate">): boolean {
  return event.endDate !== event.startDate;
}

/** First day of the week the calendar uses: the one chosen in the settings, else the language's. 0 is Sunday. */
export function weekStartsOn(): number {
  const chosen = getWeekStart();
  return chosen === "auto" ? languageWeekStart() : chosen;
}

/** First day of the week in the UI language: 0 is Sunday, 1 is Monday. */
export function languageWeekStart(): number {
  try {
    const tag = new Intl.Locale(locale()) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const firstDay = (tag.getWeekInfo?.() ?? tag.weekInfo)?.firstDay;
    // Intl counts 1 (Monday) to 7 (Sunday).
    if (firstDay) return firstDay % 7;
  } catch {
    // Older engines: fall back to Sunday, as in both supported languages.
  }
  return 0;
}

/** The days shown for a month: whole weeks, from the one holding the 1st. */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() - weekStartsOn() + 7) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => new Date(year, month, 1 - offset + i));
}

/** Short weekday names in display order, starting on the language's first day. */
export function weekdayNames(): string[] {
  const start = weekStartsOn();
  const formatter = new Intl.DateTimeFormat(locale(), { weekday: "short" });
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) =>
    formatter.format(new Date(2023, 0, 1 + ((start + i) % 7))).replace(/\.$/, ""),
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1);
}

/** "Dezembro de 2026", "December 2026". */
export function formatMonthTitle(year: number, month: number): string {
  return capitalize(
    new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(new Date(year, month, 1)),
  );
}

/** "Dezembro", "December": the month alone, for the page title. */
export function formatMonthName(year: number, month: number): string {
  return capitalize(new Intl.DateTimeFormat(locale(), { month: "long" }).format(new Date(year, month, 1)));
}

/** "QUA", "WED": the weekday of a day, for a date tile. */
export function formatWeekdayShort(iso: string): string {
  return new Intl.DateTimeFormat(locale(), { weekday: "short" })
    .format(parseIsoDate(iso))
    .replace(/\.$/, "")
    .toLocaleUpperCase(locale());
}

/** "DEZ", "DEC": the month of a day, for a date tile. */
export function formatMonthShort(iso: string): string {
  return new Intl.DateTimeFormat(locale(), { month: "short" })
    .format(parseIsoDate(iso))
    .replace(/\.$/, "")
    .toLocaleUpperCase(locale());
}

/** "Quarta-feira, 2 de dezembro", "Wednesday, December 2". */
export function formatDayTitle(iso: string): string {
  return capitalize(
    new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "long" }).format(
      parseIsoDate(iso),
    ),
  );
}

/** "2 – 5 de dezembro", "December 2 – 5"; the year only outside the current one. */
export function formatDayRange(first: string, last: string): string {
  const start = parseIsoDate(first);
  const end = parseIsoDate(last);
  const thisYear = new Date().getFullYear();
  const showYear = start.getFullYear() !== thisYear || end.getFullYear() !== thisYear;
  return new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "long",
    ...(showYear ? { year: "numeric" } : {}),
  }).formatRange(start, end);
}

/** "2 de dez.", "Dec 2": a day in a list of days. */
export function formatShortDay(iso: string): string {
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(parseIsoDate(iso));
}

/** A stored HH:MM, as the chosen hour format writes it. */
export function formatEventTime(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return formatTime(new Date(2000, 0, 1, hour, minute));
}

/** Local date and time of a YYYY-MM-DD day at HH:MM. */
function atTime(iso: string, time: string): Date {
  const date = parseIsoDate(iso);
  const [hour, minute] = time.split(":").map(Number);
  date.setHours(hour, minute);
  return date;
}

/**
 * When an event takes place, in the UI language:
 * - one day: "All day", "09:30" or "09:30 – 10:00";
 * - several whole days: "Dec 20 – 27";
 * - several days at a time: "Dec 31, 10:00 PM – Jan 1, 2:00 AM".
 * The year shows only when the event is not in the current one.
 */
export function formatEventWhen(
  event: Pick<CalendarEvent, "startDate" | "endDate" | "startTime" | "endTime">,
): string {
  if (!isMultiDay(event)) {
    if (!event.startTime) return t("calendarAllDay");
    const start = formatEventTime(event.startTime);
    return event.endTime ? `${start} – ${formatEventTime(event.endTime)}` : start;
  }
  const thisYear = new Date().getFullYear();
  const showYear =
    parseIsoDate(event.startDate).getFullYear() !== thisYear ||
    parseIsoDate(event.endDate).getFullYear() !== thisYear;
  const dayParts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    ...(showYear ? { year: "numeric" } : {}),
  };
  if (!event.startTime) {
    return new Intl.DateTimeFormat(locale(), dayParts).formatRange(
      parseIsoDate(event.startDate),
      parseIsoDate(event.endDate),
    );
  }
  const { hourCycle } = getDateFormats();
  const formatter = new Intl.DateTimeFormat(locale(), {
    ...dayParts,
    hour: "numeric",
    minute: "2-digit",
    ...(hourCycle === "auto" ? {} : { hourCycle }),
  });
  const start = atTime(event.startDate, event.startTime);
  // Without an end time the event ends with its last day: show only that day.
  if (!event.endTime) {
    return `${formatter.format(start)} – ${new Intl.DateTimeFormat(locale(), dayParts).format(parseIsoDate(event.endDate))}`;
  }
  return formatter.formatRange(start, atTime(event.endDate, event.endTime));
}
