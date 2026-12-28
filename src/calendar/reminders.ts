// Reminders: a system notification some minutes before an event starts, for
// the events of every workspace. They come while the app is open; a reminder
// whose time passed while it was closed (or the computer slept) still comes if
// it is at most a few minutes late, and never twice.

import { useEffect } from "react";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

import { listEvents, onEventsChanged, type CalendarEvent } from "../api/events";
import { format, t } from "../i18n";
import { addDays, formatEventWhen, formatShortDay, parseIsoDate, todayIso } from "./calendarDates";

/** How often the reminders due are checked. */
const CHECK_MS = 20_000;
/** How often the upcoming events are read again (also after any outside edit). */
const RELOAD_MS = 5 * 60_000;
/** How late a reminder may still come, e.g. after the computer woke up. */
const LATE_MS = 10 * 60_000;
/** How far ahead to look: the earliest reminder is four weeks before. */
const AHEAD_DAYS = 29;
/** The hour a whole-day event's reminder counts from. */
const ALL_DAY_HOUR = 9;

/** The reminders already shown, by key, with when they were due; kept a few days. */
const SHOWN_KEY = "perai-anota.remindersShown";
const KEEP_SHOWN_MS = 3 * 24 * 60 * 60_000;

/** When an occurrence starts, for its reminder: its start time, or 09:00 for a whole-day event. */
export function reminderBase(event: Pick<CalendarEvent, "startDate" | "startTime">): Date {
  const date = parseIsoDate(event.startDate);
  if (event.startTime) {
    const [hour, minute] = event.startTime.split(":").map(Number);
    date.setHours(hour, minute);
  } else {
    date.setHours(ALL_DAY_HOUR, 0);
  }
  return date;
}

/** When an occurrence's reminder is due, or null without a reminder. */
export function reminderDue(event: Pick<CalendarEvent, "startDate" | "startTime" | "reminder">): Date | null {
  if (event.reminder === null) return null;
  return new Date(reminderBase(event).getTime() - event.reminder * 60_000);
}

/** One key per occurrence and reminder, so moving the event or its reminder reminds again. */
function reminderKey(event: CalendarEvent): string {
  return `${event.id}:${event.startDate}:${event.startTime ?? ""}:${event.reminder}`;
}

function loadShown(): Map<string, number> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "{}");
    if (stored && typeof stored === "object") {
      return new Map(Object.entries(stored).filter((entry): entry is [string, number] => typeof entry[1] === "number"));
    }
  } catch {
    // Unreadable: start over.
  }
  return new Map();
}

function saveShown(shown: Map<string, number>, now: number): void {
  for (const [key, due] of shown) if (now - due > KEEP_SHOWN_MS) shown.delete(key);
  localStorage.setItem(SHOWN_KEY, JSON.stringify(Object.fromEntries(shown)));
}

/** "Starts in 10 minutes", "Starting now", or the day for a reminder days ahead. */
export function reminderText(event: CalendarEvent, now: Date): string {
  const minutes = Math.round((reminderBase(event).getTime() - now.getTime()) / 60_000);
  const when = formatEventWhen(event);
  if (minutes <= 0) return event.startTime ? `${t("reminderNow")} · ${when}` : when;
  if (minutes < 60) return `${format("reminderInMinutes", { count: String(minutes) })} · ${when}`;
  if (event.startDate === todayIso()) return `${t("calendarToday")} · ${when}`;
  return `${formatShortDay(event.startDate)} · ${when}`;
}

let permission: Promise<boolean> | null = null;

/** Whether the system lets the app show notifications, asking once. */
export function notificationsAllowed(): Promise<boolean> {
  permission ??= isPermissionGranted()
    .then((granted) => granted || requestPermission().then((answer) => answer === "granted"))
    .catch(() => false);
  return permission;
}

/**
 * Shows the reminders of the events of `workspaceIds` as they come due.
 * Events are read again after the app changes one, and when `revision`
 * changes (an outside edit, such as an assistant's over MCP).
 */
export function useEventReminders(workspaceIds: readonly number[], revision: number): void {
  const ids = workspaceIds.join(",");
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    let events: CalendarEvent[] = [];
    const shown = loadShown();

    const reload = async () => {
      const today = todayIso();
      try {
        // From yesterday: an event of yesterday may still be reminded of just after midnight.
        const lists = await Promise.all(
          ids.split(",").map((id) => listEvents(Number(id), addDays(today, -1), addDays(today, AHEAD_DAYS))),
        );
        if (!cancelled) {
          events = lists.flat().filter((event) => event.reminder !== null);
          check();
        }
      } catch {
        // Try again at the next reload.
      }
    };

    const check = () => {
      const now = new Date();
      const due = events.filter((event) => {
        const at = reminderDue(event);
        return at !== null && at <= now && now.getTime() - at.getTime() <= LATE_MS && !shown.has(reminderKey(event));
      });
      if (due.length === 0) return;
      for (const event of due) shown.set(reminderKey(event), reminderDue(event)!.getTime());
      saveShown(shown, now.getTime());
      void notificationsAllowed().then((allowed) => {
        if (!allowed || cancelled) return;
        for (const event of due) {
          sendNotification({ title: event.title || t(event.locked ? "privateEvent" : "untitledEvent"), body: reminderText(event, now) });
        }
      });
    };

    void reload();
    const stopListening = onEventsChanged(() => void reload());
    const checkTimer = window.setInterval(check, CHECK_MS);
    const reloadTimer = window.setInterval(() => void reload(), RELOAD_MS);
    return () => {
      cancelled = true;
      stopListening();
      window.clearInterval(checkTimer);
      window.clearInterval(reloadTimer);
    };
  }, [ids, revision]);
}
