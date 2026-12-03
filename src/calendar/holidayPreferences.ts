// Which places' holidays the calendar shows, kept on this computer only
// (localStorage) like the other view preferences. Components re-render when
// it changes.

import { useSyncExternalStore } from "react";

import { getLanguage } from "../i18n";
import { HOLIDAY_REGIONS, type HolidayRegion } from "./holidays";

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
