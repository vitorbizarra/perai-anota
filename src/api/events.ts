import { invoke } from "@tauri-apps/api/core";

/**
 * Mirrors `db::events::Event` in Rust: an event from its start date to its end
 * date. Dates and times are local wall-clock text.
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
}

/** What the event dialog edits; mirrors `db::events::EventFields`. */
export type EventFields = Pick<CalendarEvent, "title" | "startDate" | "endDate" | "startTime" | "endTime" | "notes" | "color">;

/** Events taking place on any day from `from` to `to` (YYYY-MM-DD, inclusive), in start order. */
export function listEvents(workspaceId: number, from: string, to: string): Promise<CalendarEvent[]> {
  return invoke("list_events", { workspaceId, from, to });
}

export function createEvent(workspaceId: number, fields: EventFields): Promise<CalendarEvent> {
  return invoke("create_event", { workspaceId, fields });
}

export function updateEvent(id: number, fields: EventFields): Promise<CalendarEvent> {
  return invoke("update_event", { id, fields });
}

export function deleteEvent(id: number): Promise<void> {
  return invoke("delete_event", { id });
}
