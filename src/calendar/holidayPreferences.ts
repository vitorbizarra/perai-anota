// Where the calendar's holidays come from, kept on this computer only
// (localStorage) like the other view preferences. Components re-render when
// it changes.

import { useSyncExternalStore } from "react";

import { getLanguage } from "../i18n";
import { HOLIDAY_REGIONS, type HolidayRegion } from "./holidays";

const STORAGE_KEY = "perai-anota.holidayRegion";
/** Stored when the user turned holidays off. */
const NONE = "none";

/**
 * Until the user picks one: Brazil for the app in Brazilian Portuguese, else
 * the country in the system's language, if the calendar knows it. (WebView2
 * may report en-US whatever the system's language.)
 */
function defaultRegion(): HolidayRegion | null {
  if (getLanguage() === "pt-BR") return "BR";
  for (const tag of navigator.languages) {
    const [language, country] = tag.split("-");
    if (country && (HOLIDAY_REGIONS as readonly string[]).includes(country.toUpperCase())) {
      return country.toUpperCase() as HolidayRegion;
    }
    if (language === "pt" && !country) return "BR";
  }
  return null;
}

function load(): HolidayRegion | null {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === NONE) return null;
  if ((HOLIDAY_REGIONS as readonly (string | null)[]).includes(stored)) return stored as HolidayRegion;
  return defaultRegion();
}

let region = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The place whose holidays the calendar shows; null shows none. */
export function useHolidayRegion(): HolidayRegion | null {
  return useSyncExternalStore(subscribe, () => region);
}

export function setHolidayRegion(value: HolidayRegion | null): void {
  if (region === value) return;
  region = value;
  localStorage.setItem(STORAGE_KEY, value ?? NONE);
  for (const listener of listeners) listener();
}
