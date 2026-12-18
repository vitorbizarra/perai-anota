// How the app writes dates and times, chosen separately for each place that shows
// one. Formats follow the UI language; the choice only picks among its styles.
// Kept on this computer only (localStorage) like the other view preferences.

import { useSyncExternalStore } from "react";

import { locale, t } from "./i18n";

export const TEMPLATE_DATE_FORMATS = ["long", "medium", "short", "iso"] as const;
export const TRASH_DATE_FORMATS = ["short", "medium", "long", "iso"] as const;
export const RECENT_TIME_FORMATS = ["relative", "dateTime", "date"] as const;
export const HOUR_CYCLES = ["auto", "h23", "h12"] as const;

export interface DateFormats {
  /** The date templates write into new pages ("Meeting – ..."). */
  template: (typeof TEMPLATE_DATE_FORMATS)[number];
  /** When a page went to the trash. */
  trash: (typeof TRASH_DATE_FORMATS)[number];
  /** When a recent page was last opened, on the start screen. */
  recent: (typeof RECENT_TIME_FORMATS)[number];
  /** 24 or 12 hours for every time shown; "auto" follows the language. */
  hourCycle: (typeof HOUR_CYCLES)[number];
}

const DEFAULTS: DateFormats = { template: "long", trash: "short", recent: "relative", hourCycle: "auto" };
const ALLOWED: { [K in keyof DateFormats]: readonly DateFormats[K][] } = {
  template: TEMPLATE_DATE_FORMATS,
  trash: TRASH_DATE_FORMATS,
  recent: RECENT_TIME_FORMATS,
  hourCycle: HOUR_CYCLES,
};
const STORAGE_KEY = "perai-anota.dateFormats";

/** The saved formats; unknown or missing values fall back to the defaults. */
function load(): DateFormats {
  const formats = { ...DEFAULTS };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    for (const key of Object.keys(DEFAULTS) as (keyof DateFormats)[]) {
      const value = stored[key];
      if ((ALLOWED[key] as readonly unknown[]).includes(value)) {
        (formats as Record<string, unknown>)[key] = value;
      }
    }
  } catch {
    // A damaged value just means the defaults.
  }
  return formats;
}

let current: DateFormats = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDateFormats(): DateFormats {
  return current;
}

/** The chosen formats; components using them re-render when one changes. */
export function useDateFormats(): DateFormats {
  return useSyncExternalStore(subscribe, getDateFormats);
}

export function setDateFormat<K extends keyof DateFormats>(key: K, value: DateFormats[K]): void {
  if (current[key] === value) return;
  current = { ...current, [key]: value };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  for (const listener of listeners) listener();
}

/** Whether every format is still the language default. */
export function isDefaultDateFormats(formats: DateFormats): boolean {
  return (Object.keys(DEFAULTS) as (keyof DateFormats)[]).every((key) => formats[key] === DEFAULTS[key]);
}

/** Goes back to the language's own formats for every date and time. */
export function resetDateFormats(): void {
  if (isDefaultDateFormats(current)) return;
  current = { ...DEFAULTS };
  localStorage.removeItem(STORAGE_KEY);
  for (const listener of listeners) listener();
}

const pad = (value: number) => String(value).padStart(2, "0");

/** 2026-12-02: the same in every language. */
function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type DateStyle = "long" | "medium" | "short";

/**
 * The parts of each date style. Spelled out rather than dateStyle, which cannot
 * be combined with the hour and minute parts below.
 */
const DATE_PARTS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  long: { day: "numeric", month: "long", year: "numeric" },
  medium: { day: "numeric", month: "short", year: "numeric" },
  short: { day: "2-digit", month: "2-digit", year: "numeric" },
};

/** Hour and minute, with a numeric hour: "2:30 PM" rather than "02:30 PM". */
function timeParts(hourCycle: DateFormats["hourCycle"]): Intl.DateTimeFormatOptions {
  return { hour: "numeric", minute: "2-digit", ...(hourCycle === "auto" ? {} : { hourCycle }) };
}

function time(date: Date, hourCycle: DateFormats["hourCycle"]): string {
  return new Intl.DateTimeFormat(locale(), timeParts(hourCycle)).format(date);
}

/** A date alone, in one of the language's styles or as ISO. */
function dateOnly(date: Date, style: DateStyle | "iso"): string {
  if (style === "iso") return isoDate(date);
  return new Intl.DateTimeFormat(locale(), DATE_PARTS[style]).format(date);
}

/** A date and its time, in one of the language's styles or as ISO. */
function dateTime(date: Date, style: DateStyle | "iso", hourCycle: DateFormats["hourCycle"]): string {
  if (style === "iso") return `${isoDate(date)} ${time(date, hourCycle)}`;
  return new Intl.DateTimeFormat(locale(), { ...DATE_PARTS[style], ...timeParts(hourCycle) }).format(date);
}

/** "5 minutes ago", "yesterday"... in the UI language. */
export function relative(date: Date): string {
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const formatter = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit);
  }
  return t("justNow");
}

export function formatTemplateDate(date: Date, formats: Partial<DateFormats> = {}): string {
  const { template } = { ...current, ...formats };
  return dateOnly(date, template);
}

export function formatTrashDate(date: Date, formats: Partial<DateFormats> = {}): string {
  const { trash, hourCycle } = { ...current, ...formats };
  return dateTime(date, trash, hourCycle);
}

export function formatRecentTime(date: Date, formats: Partial<DateFormats> = {}): string {
  const { recent, hourCycle } = { ...current, ...formats };
  if (recent === "relative") return relative(date);
  if (recent === "date") return dateOnly(date, "short");
  return dateTime(date, "short", hourCycle);
}

/** A date alone, short: 02/12/2026. */
export function formatShortDate(date: Date): string {
  return dateOnly(date, "short");
}

/** A time of day alone, as the hour format writes it. */
export function formatTime(date: Date, formats: Partial<DateFormats> = {}): string {
  const { hourCycle } = { ...current, ...formats };
  return time(date, hourCycle);
}
