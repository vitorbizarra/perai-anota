// The days chosen on the calendar, as in a file manager: a click picks one
// day, Ctrl (⌘ on macOS) + click adds or removes a day, and Shift + click picks
// every day from the last clicked one. Days are YYYY-MM-DD.

import { addDays, daysBetween } from "./calendarDates";

export interface DaySelection {
  days: ReadonlySet<string>;
  /** Where a Shift + click range starts: the last day clicked without Shift. */
  anchor: string;
}

export interface ClickModifiers {
  /** Ctrl, or ⌘ on macOS. */
  toggle: boolean;
  shift: boolean;
}

export function singleDay(iso: string): DaySelection {
  return { days: new Set([iso]), anchor: iso };
}

/** Every day from one day to another, in order, whichever comes first. */
export function dayRange(a: string, b: string): string[] {
  const [first, last] = a <= b ? [a, b] : [b, a];
  return Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addDays(first, i));
}

/** The selection after clicking a day with the given keys held. */
export function clickDay(selection: DaySelection, iso: string, keys: ClickModifiers): DaySelection {
  if (keys.shift) {
    const range = dayRange(selection.anchor, iso);
    // Ctrl + Shift adds the range to the days already chosen.
    const days = keys.toggle ? new Set([...selection.days, ...range]) : new Set(range);
    return { days, anchor: selection.anchor };
  }
  if (keys.toggle) {
    const days = new Set(selection.days);
    if (days.has(iso)) days.delete(iso);
    else days.add(iso);
    // Removing the last day leaves that day chosen: there is always one.
    return days.size > 0 ? { days, anchor: iso } : singleDay(iso);
  }
  return singleDay(iso);
}

/** The chosen days in calendar order. */
export function sortedDays(selection: DaySelection): string[] {
  return [...selection.days].sort();
}

/** Whether sorted days follow each other with no gap. */
export function isContiguous(sorted: readonly string[]): boolean {
  return sorted.length > 0 && daysBetween(sorted[0], sorted[sorted.length - 1]) === sorted.length - 1;
}
