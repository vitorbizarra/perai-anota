// The first day of the week, as the user picked it in the calendar settings,
// kept on this computer only (localStorage) like the other view preferences.
// "auto" follows the app's language. Components re-render when it changes.

import { useSyncExternalStore } from "react";

export type WeekStart = "auto" | 0 | 1 | 6;

/** The choices offered: the language's, Sunday, Monday and Saturday. */
export const WEEK_STARTS: readonly WeekStart[] = ["auto", 0, 1, 6];

const STORAGE_KEY = "perai-anota.weekStart";

function load(): WeekStart {
  const stored = localStorage.getItem(STORAGE_KEY);
  const day = Number(stored);
  return stored !== null && (WEEK_STARTS as readonly unknown[]).includes(day) ? (day as WeekStart) : "auto";
}

let weekStart: WeekStart = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getWeekStart(): WeekStart {
  return weekStart;
}

/** The chosen first day of the week; also makes the component re-render when it changes. */
export function useWeekStart(): WeekStart {
  return useSyncExternalStore(subscribe, () => weekStart);
}

export function setWeekStart(value: WeekStart): void {
  if (value === weekStart) return;
  weekStart = value;
  if (value === "auto") localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, String(value));
  for (const listener of listeners) listener();
}
