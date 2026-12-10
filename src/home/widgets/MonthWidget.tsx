import { useEffect, useMemo, useState } from "react";

import { useWeekStart } from "../../calendar/weekStartPreference";

import { listEvents } from "../../api/events";
import {
  addDays,
  formatDayTitle,
  formatMonthTitle,
  monthGrid,
  parseIsoDate,
  toIsoDate,
  weekdayNames,
} from "../../calendar/calendarDates";
import { useDimOptionalHolidays, useShownHolidays } from "../../calendar/holidayPreferences";
import { t } from "../../i18n";
import { ChevronIcon, ChevronLeftIcon } from "../../sidebar/icons";
import type { WidgetProps } from "../widgetTypes";
import { useToday } from "./shared";

/** This month's days, marking today, days with events and holidays. */
export function MonthWidget({ context }: WidgetProps) {
  const { workspaceId, revision, onError, onOpenCalendar } = context;
  const today = useToday();
  const [month, setMonth] = useState(() => {
    const date = parseIsoDate(today);
    return { year: date.getFullYear(), month: date.getMonth() };
  });
  const weekStart = useWeekStart();
  const days = useMemo(() => monthGrid(month.year, month.month), [month, weekStart]);
  const first = toIsoDate(days[0]);
  const last = toIsoDate(days[days.length - 1]);
  const [busyDays, setBusyDays] = useState<Set<string>>(new Set());
  const holidays = useShownHolidays(first, last, true);
  const dimOptional = useDimOptionalHolidays();

  useEffect(() => {
    let cancelled = false;
    listEvents(workspaceId, first, last)
      .then((events) => {
        if (cancelled) return;
        const busy = new Set<string>();
        for (const event of events) {
          for (let day = event.startDate < first ? first : event.startDate; day <= event.endDate && day <= last; day = addDays(day, 1)) {
            busy.add(day);
          }
        }
        setBusyDays(busy);
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [workspaceId, first, last, revision, onError]);

  const shift = (delta: number) =>
    setMonth(({ year, month }) => {
      const date = new Date(year, month + delta, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });

  return (
    <div className="widget-month">
      <header className="widget-header">
        <h2 className="widget-title widget-month-title">{formatMonthTitle(month.year, month.month)}</h2>
        <div className="widget-header-actions">
          <button
            type="button"
            className="widget-header-button"
            onClick={() => shift(-1)}
            aria-label={t("calendarPreviousMonth")}
            title={t("calendarPreviousMonth")}
          >
            <ChevronLeftIcon />
          </button>
          <button
            type="button"
            className="widget-header-button"
            onClick={() => shift(1)}
            aria-label={t("calendarNextMonth")}
            title={t("calendarNextMonth")}
          >
            <ChevronIcon expanded={false} />
          </button>
        </div>
      </header>
      <div className="widget-month-grid" role="grid">
        {weekdayNames().map((name) => (
          <span key={name} className="widget-month-weekday" role="columnheader">
            {name.charAt(0).toLocaleUpperCase()}
          </span>
        ))}
        {days.map((date) => {
          const iso = toIsoDate(date);
          const dayHolidays = holidays.get(iso) ?? [];
          // A holiday's name before an optional day's on the same day.
          const holiday = dayHolidays.find((h) => !h.optional) ?? dayHolidays[0];
          const classes = ["widget-month-day"];
          if (date.getMonth() !== month.month) classes.push("outside");
          if (iso === today) classes.push("today");
          if (holiday) classes.push(dimOptional && holiday.optional ? "holiday optional" : "holiday");
          const label = holiday ? `${formatDayTitle(iso)} · ${holiday.name}` : formatDayTitle(iso);
          return (
            <button
              key={iso}
              type="button"
              role="gridcell"
              className={classes.join(" ")}
              onClick={() => onOpenCalendar(iso)}
              title={label}
              aria-label={label}
            >
              {date.getDate()}
              {busyDays.has(iso) && <span className="widget-month-dot" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
