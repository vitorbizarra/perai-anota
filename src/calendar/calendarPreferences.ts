// How the calendar looks and what new events start with, as the user set it
// in Settings › Calendar. Kept on this computer only (localStorage), like the
// first day of the week and the holiday places. Components re-render when a
// preference changes.

import { useSyncExternalStore } from "react";

import { WORKSPACE_COLORS } from "../api/workspaces";
import { format, t } from "../i18n";
import { formatEventTime } from "./calendarDates";

/** How long a new event lasts: all day, or minutes from its start. */
export type DefaultDuration = "allDay" | "30" | "60" | "120";
/** Minutes before the start a new event reminds of it, or none. */
export type DefaultReminder = "none" | "0" | "5" | "10" | "15" | "30" | "60" | "1440";
/** The start time offered for a new timed event. */
export type DefaultStart = "nextHour" | "morning";
/** Saturday and Sunday: like the other days, shaded, shaded and narrower, or left out. */
export type WeekendStyle = "plain" | "shaded" | "narrow" | "hidden";
/** Days of the previous and next months filling the grid: dimmed, or empty cells. */
export type OutsideDays = "dimmed" | "blank";
/** The panel beside the month: always there, opened by clicking a day, or never. */
export type DayPanel = "always" | "onClick" | "hidden";
/** Optional days off (pontos facultativos): shown like holidays, dimmed, or not at all. */
export type OptionalHolidays = "show" | "dim" | "hide";

export interface CalendarPreferences {
  defaultDuration: DefaultDuration;
  defaultStart: DefaultStart;
  defaultReminder: DefaultReminder;
  /** A `WORKSPACE_COLORS` key; null uses the accent color. */
  defaultColor: string | null;
  /** The week's number (ISO 8601) at the start of each row of the month. */
  weekNumbers: boolean;
  weekends: WeekendStyle;
  outsideDays: OutsideDays;
  dayPanel: DayPanel;
  optionalHolidays: OptionalHolidays;
  /** Holidays in the start screen's Agenda and Month widgets. */
  widgetHolidays: boolean;
}

export const DEFAULT_DURATIONS: readonly DefaultDuration[] = ["allDay", "30", "60", "120"];
export const DEFAULT_STARTS: readonly DefaultStart[] = ["nextHour", "morning"];
/** The reminders offered, in the settings and in the event dialog. */
export const REMINDERS: readonly DefaultReminder[] = ["none", "0", "5", "10", "15", "30", "60", "1440"];
export const WEEKEND_STYLES: readonly WeekendStyle[] = ["plain", "shaded", "narrow", "hidden"];
export const OUTSIDE_DAYS: readonly OutsideDays[] = ["dimmed", "blank"];
export const DAY_PANELS: readonly DayPanel[] = ["always", "onClick", "hidden"];
export const OPTIONAL_HOLIDAYS: readonly OptionalHolidays[] = ["show", "dim", "hide"];

const DEFAULTS: CalendarPreferences = {
  defaultDuration: "60",
  defaultStart: "nextHour",
  defaultReminder: "none",
  defaultColor: null,
  weekNumbers: false,
  weekends: "shaded",
  outsideDays: "dimmed",
  dayPanel: "always",
  optionalHolidays: "dim",
  widgetHolidays: true,
};

const STORAGE_KEY = "perai-anota.calendar";

/** The stored value when it is one of `options`, else the default. */
function pick<T>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function load(): CalendarPreferences {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (parsed && typeof parsed === "object") stored = parsed as Record<string, unknown>;
  } catch {
    // Unreadable: start over from the defaults.
  }
  const color = stored.defaultColor;
  return {
    defaultDuration: pick(stored.defaultDuration, DEFAULT_DURATIONS, DEFAULTS.defaultDuration),
    defaultStart: pick(stored.defaultStart, DEFAULT_STARTS, DEFAULTS.defaultStart),
    defaultReminder: pick(stored.defaultReminder, REMINDERS, DEFAULTS.defaultReminder),
    defaultColor: typeof color === "string" && color in WORKSPACE_COLORS ? color : null,
    weekNumbers: typeof stored.weekNumbers === "boolean" ? stored.weekNumbers : DEFAULTS.weekNumbers,
    weekends: pick(stored.weekends, WEEKEND_STYLES, DEFAULTS.weekends),
    outsideDays: pick(stored.outsideDays, OUTSIDE_DAYS, DEFAULTS.outsideDays),
    dayPanel: pick(stored.dayPanel, DAY_PANELS, DEFAULTS.dayPanel),
    optionalHolidays: pick(stored.optionalHolidays, OPTIONAL_HOLIDAYS, DEFAULTS.optionalHolidays),
    widgetHolidays:
      typeof stored.widgetHolidays === "boolean" ? stored.widgetHolidays : DEFAULTS.widgetHolidays,
  };
}

let preferences: CalendarPreferences = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCalendarPreferences(): CalendarPreferences {
  return preferences;
}

/** The calendar preferences; also makes the component re-render when one changes. */
export function useCalendarPreferences(): CalendarPreferences {
  return useSyncExternalStore(subscribe, () => preferences);
}

export function setCalendarPreference<K extends keyof CalendarPreferences>(
  key: K,
  value: CalendarPreferences[K],
): void {
  if (preferences[key] === value) return;
  preferences = { ...preferences, [key]: value };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  for (const listener of listeners) listener();
}

/** A reminder choice as stored in an event: minutes before, or null for none. */
export function reminderMinutes(choice: DefaultReminder): number | null {
  return choice === "none" ? null : Number(choice);
}

/**
 * A reminder in words: "No reminder", "When it starts", "10 minutes before",
 * "1 day before". For a whole-day event, "When it starts" reads "At 9:00".
 */
export function reminderLabel(minutes: number | null, timed = true): string {
  if (minutes === null) return t("reminderNone");
  if (minutes === 0) return timed ? t("reminderAtStart") : format("reminderAtNine", { time: formatEventTime("09:00") });
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? t("reminderDayBefore") : format("reminderDaysBefore", { count: String(days) });
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? t("reminderHourBefore") : format("reminderHoursBefore", { count: String(hours) });
  }
  return format("reminderMinutesBefore", { count: String(minutes) });
}

/** HH:MM for minutes since midnight, kept within the day (00:00 to 23:59). */
function toTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(minutes, 23 * 60 + 59));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** The start time offered for a new timed event: the next full hour (until 23:00) or 09:00. */
export function suggestedStartTime(now = new Date()): string {
  if (getCalendarPreferences().defaultStart === "morning") return "09:00";
  return toTime(Math.min(now.getHours() + 1, 23) * 60);
}

/** The end time for an event starting at `start` that lasts `minutes`, within the same day. */
export function endTimeAfter(start: string, minutes: number): string {
  return toTime(toMinutes(start) + minutes);
}

/** Minutes between two HH:MM times of the same day. */
export function minutesBetween(start: string, end: string): number {
  return toMinutes(end) - toMinutes(start);
}

/**
 * The ISO 8601 week number of the week holding `day`: weeks start on Monday
 * and the first one holds the year's first Thursday.
 */
export function isoWeekNumber(day: Date): number {
  const date = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  // The Thursday of this ISO week decides the year.
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7));
  const firstThursday = new Date(date.getFullYear(), 0, 4);
  firstThursday.setDate(firstThursday.getDate() + 3 - ((firstThursday.getDay() + 6) % 7));
  return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
}
