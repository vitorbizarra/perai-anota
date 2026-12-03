// The days the workspace's pages were written on, for the "Activity" and pet
// widgets: a year of days, the streak of days in a row and today's writing.

import { useEffect, useMemo, useState } from "react";

import { listActivity, type ActivityDay } from "../../api/home";
import { addDays, parseIsoDate, weekStartsOn } from "../../calendar/calendarDates";
import type { HomeContext } from "../widgetTypes";
import { useToday } from "./shared";

/** Days fetched: a year and some, to fill the widest map. */
const DAYS_FETCHED = 400;

export interface Activity {
  /** Days written on, by YYYY-MM-DD. */
  days: Map<string, ActivityDay>;
  /** Days in a row written on, up to today (or yesterday, while today is still open). */
  streak: number;
  /** Saves today. */
  today: number;
  /** The last day written on, or null for none. */
  last: string | null;
  loaded: boolean;
}

/** Counts the days in a row in `has`, back from `today`; a today not written yet keeps yesterday's streak. */
export function streakUpTo(today: string, has: (day: string) => boolean): number {
  let day = has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (has(day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}

/** The days of the weeks up to `today`'s, from the first day of the week as the calendar has it. */
export function calendarWeeks(today: string, weeks = 1): string[] {
  const offset = (parseIsoDate(today).getDay() - weekStartsOn() + 7) % 7;
  const first = addDays(today, -offset - (weeks - 1) * 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
}

export function useActivity(context: Pick<HomeContext, "workspaceId" | "revision" | "onError">): Activity {
  const { workspaceId, revision, onError } = context;
  const today = useToday();
  const [list, setList] = useState<ActivityDay[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listActivity(workspaceId, addDays(today, -DAYS_FETCHED))
      .then((found) => {
        if (!cancelled) setList(found);
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [workspaceId, revision, today, onError]);

  return useMemo(() => {
    const days = new Map((list ?? []).map((day) => [day.day, day]));
    return {
      days,
      streak: streakUpTo(today, (day) => days.has(day)),
      today: days.get(today)?.edits ?? 0,
      last: list && list.length > 0 ? list[list.length - 1].day : null,
      loaded: list !== null,
    };
  }, [list, today]);
}
