// Which places' holidays the calendar shows, kept on this computer only
// (localStorage) like the other view preferences. Components re-render when
// it changes.

import { useMemo, useSyncExternalStore } from "react";

import { getLanguage, useLanguage } from "../i18n";
import { useCalendarPreferences } from "./calendarPreferences";
import { HOLIDAY_REGIONS, holidaysBetween, type Holiday, type HolidayRegion } from "./holidays";

/** A JSON list of places; an empty list when the user turned them all off. */
const STORAGE_KEY = "perai-anota.holidayRegions";

const isRegion = (value: unknown): value is HolidayRegion =>
  (HOLIDAY_REGIONS as readonly unknown[]).includes(value);

/**
 * Until the user picks: Brazil for the app in Brazilian Portuguese, else the
 * country in the system's language, if the calendar knows it. (WebView2 may
 * report en-US whatever the system's language.)
 */
function defaultRegions(): HolidayRegion[] {
  if (getLanguage() === "pt-BR") return ["BR"];
  for (const tag of navigator.languages) {
    const [language, country] = tag.split("-");
    const code = country?.toUpperCase();
    if (isRegion(code)) return [code];
    if (language === "pt" && !country) return ["BR"];
  }
  return [];
}

function load(): HolidayRegion[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(stored)) return HOLIDAY_REGIONS.filter((region) => stored.includes(region));
  } catch {
    // Unreadable: start over from the default.
  }
  return defaultRegions();
}

let regions: readonly HolidayRegion[] = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The places whose holidays the calendar shows, in the settings' order; empty shows none. */
export function useHolidayRegions(): readonly HolidayRegion[] {
  return useSyncExternalStore(subscribe, () => regions);
}

/** Shows or hides one place's holidays. */
export function setHolidayRegionShown(region: HolidayRegion, shown: boolean): void {
  if (regions.includes(region) === shown) return;
  regions = HOLIDAY_REGIONS.filter((r) => (r === region ? shown : regions.includes(r)));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(regions));
  for (const listener of listeners) listener();
}

/**
 * The holidays to show from `from` to `to` (YYYY-MM-DD), by day, named in the
 * app's language: without the optional days off when the settings hide them,
 * and none in the Agenda and Month widgets (`widget`) when turned off there.
 */
export function useShownHolidays(from: string, to: string, widget = false): Map<string, Holiday[]> {
  const regions = useHolidayRegions();
  const { optionalHolidays, widgetHolidays } = useCalendarPreferences();
  // The names change with the language.
  const language = useLanguage();
  const shown = widget ? widgetHolidays : true;
  return useMemo(() => {
    if (!shown) return new Map();
    const byDay = holidaysBetween(regions, from, to);
    if (optionalHolidays === "hide") {
      for (const [day, list] of byDay) {
        const kept = list.filter((holiday) => !holiday.optional);
        if (kept.length > 0) byDay.set(day, kept);
        else byDay.delete(day);
      }
    }
    return byDay;
  }, [regions, from, to, optionalHolidays, shown, language]);
}

/** Whether optional days off look muted, apart from the holidays (else they look the same). */
export function useDimOptionalHolidays(): boolean {
  return useCalendarPreferences().optionalHolidays === "dim";
}
