import { invoke } from "@tauri-apps/api/core";

/** Mirrors `db::recurrence::Recurrence`: how an event repeats from its start date on. */
export interface Recurrence {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  /** Every how many days, weeks, months or years. */
  interval: number;
  /** Weekly only: 0 Sunday … 6 Saturday. */
  weekdays: number[];
  /** Last day it can take place on, YYYY-MM-DD. */
  until: string | null;
  /** How many times it takes place in all. */
  count: number | null;
  /**
   * Monthly or yearly only: on the start date's weekday in this week of the
   * month (1 to 4, or -1 for the last) instead of on the same day of the month.
   */
  position: number | null;
}

/** Which occurrences of a repeating event a change is for. */
export type Scope = "single" | "following" | "all";

/** An occurrence of a repeating event (its start date, as listed) and which occurrences. */
export interface Target {
  occurrence: string;
  scope: Scope;
}

/**
 * Mirrors `db::events::Event` in Rust: an event from its start date to its end
 * date. Dates and times are local wall-clock text. A repeating event comes
 * once per occurrence, each with the series' id and its own dates.
 */
export interface CalendarEvent {
  id: number;
  workspaceId: number;
  title: string;
  /** YYYY-MM-DD. */
  startDate: string;
  /** YYYY-MM-DD, never before the start date; the same day for a one-day event. */
  endDate: string;
  /** HH:MM on the start date; null for an event of whole days. */
  startTime: string | null;
  /** HH:MM on the end date, never before the start; only set with a start time. */
  endTime: string | null;
  notes: string;
  /** A `WORKSPACE_COLORS` key; null uses the accent color. */
  color: string | null;
  /** How it repeats; null for an event that takes place once. */
  recurrence: Recurrence | null;
  /**
   * Minutes before the start the app reminds of it (from 09:00 on the first
   * day for a whole-day event); null for no reminder.
   */
  reminder: number | null;
  /** In a private workspace while locked: the title and notes come empty. */
  locked: boolean;
}

/** Tells the occurrences of a repeating event apart (they share the id). */
export function occurrenceKey(event: Pick<CalendarEvent, "id" | "startDate">): string {
  return `${event.id}:${event.startDate}`;
}

/** What the event dialog edits; mirrors `db::events::EventFields`. */
export type EventFields = Pick<
  CalendarEvent,
  "title" | "startDate" | "endDate" | "startTime" | "endTime" | "notes" | "color" | "recurrence" | "reminder"
>;

/** Events taking place on any day from `from` to `to` (YYYY-MM-DD, inclusive), in start order. */
export function listEvents(workspaceId: number, from: string, to: string): Promise<CalendarEvent[]> {
  return invoke("list_events", { workspaceId, from, to });
}

const changeListeners = new Set<() => void>();

/** Calls `listener` after the app creates, changes or deletes an event; returns the unsubscribe. */
export function onEventsChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

/** Tells the listeners once `request` succeeds, whatever it returns. */
function changing<T>(request: Promise<T>): Promise<T> {
  return request.then((result) => {
    for (const listener of changeListeners) listener();
    return result;
  });
}

export function createEvent(workspaceId: number, fields: EventFields): Promise<CalendarEvent> {
  return changing(invoke("create_event", { workspaceId, fields }));
}

/** Changes an event; for some occurrences of a repeating one, give `target`. */
export function updateEvent(id: number, fields: EventFields, target?: Target): Promise<CalendarEvent> {
  return changing(invoke("update_event", { id, fields, ...target }));
}

/** Deletes an event for good; for some occurrences of a repeating one, give `target`. */
export function deleteEvent(id: number, target?: Target): Promise<void> {
  return changing(invoke("delete_event", { id, ...target }));
}
