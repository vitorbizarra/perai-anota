import { useEffect, useState, type CSSProperties } from "react";

import { listEvents, occurrenceKey, type CalendarEvent } from "../../api/events";
import { WORKSPACE_COLORS } from "../../api/workspaces";
import { addDays, formatEventWhen, formatShortDay } from "../../calendar/calendarDates";
import { useDimOptionalHolidays, useShownHolidays } from "../../calendar/holidayPreferences";
import type { Holiday } from "../../calendar/holidays";
import { useDateFormats } from "../../dateFormats";
import { t } from "../../i18n";
import { ArrowRightIcon } from "../../sidebar/icons";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader, useToday } from "./shared";

/** How far ahead "Coming up" looks. */
const AHEAD_DAYS = 60;
const UPCOMING_COUNT = 12;

function eventStyle(event: CalendarEvent): CSSProperties {
  const color = event.color ? WORKSPACE_COLORS[event.color] : undefined;
  return { "--event-color": color ?? "var(--accent)" } as CSSProperties;
}

/** Whole-day events first, then by time. */
function byTime(a: CalendarEvent, b: CalendarEvent): number {
  return (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.id - b.id;
}

function EventRow(props: { event: CalendarEvent; when: string; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="widget-row widget-event" style={eventStyle(props.event)} onClick={props.onOpen}>
        <span className="widget-event-bar" aria-hidden="true" />
        <span className="widget-row-title">{props.event.title || t("untitledEvent")}</span>
        <span className="widget-row-meta">{props.when}</span>
      </button>
    </li>
  );
}

/** A holiday among the events, with a red bar (muted for an optional day off when dimmed). */
function HolidayRow(props: { holiday: Holiday; when: string; dim: boolean; onOpen: () => void }) {
  const { holiday } = props;
  return (
    <li>
      <button
        type="button"
        className={props.dim ? "widget-row widget-event widget-agenda-holiday optional" : "widget-row widget-event widget-agenda-holiday"}
        title={holiday.optional ? `${holiday.name} (${t("holidayOptional")})` : holiday.name}
        onClick={props.onOpen}
      >
        <span className="widget-event-bar" aria-hidden="true" />
        <span className="widget-row-title">{holiday.name}</span>
        <span className="widget-row-meta">{props.when}</span>
      </button>
    </li>
  );
}

/** One holiday per name and day: Christmas of both places shows once. */
function uniqueHolidays(list: readonly Holiday[]): Holiday[] {
  const seen = new Set<string>();
  return list.filter((holiday) => {
    const key = `${holiday.date}:${holiday.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Today's events and holidays, then the next ones. */
export function AgendaWidget({ widget, context }: WidgetProps) {
  const { workspaceId, revision, onError, onOpenCalendar } = context;
  const today = useToday();
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  useDateFormats();

  useEffect(() => {
    let cancelled = false;
    listEvents(workspaceId, today, addDays(today, AHEAD_DAYS))
      .then((found) => {
        if (!cancelled) setEvents(found);
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [workspaceId, today, revision, onError]);

  const holidays = useShownHolidays(today, addDays(today, AHEAD_DAYS), true);
  const dimOptional = useDimOptionalHolidays();
  const info = WIDGET_INFO[widget.kind];
  const todays = (events ?? []).filter((event) => event.startDate <= today).sort(byTime);
  const todaysHolidays = uniqueHolidays(holidays.get(today) ?? []);
  // The next events and holidays together, by day, holidays first on their day.
  const upcoming = [
    ...uniqueHolidays([...holidays.entries()].filter(([day]) => day > today).flatMap(([, list]) => list)).map(
      (holiday) => ({ day: holiday.date, holiday }),
    ),
    ...(events ?? []).filter((event) => event.startDate > today).map((event) => ({ day: event.startDate, event })),
  ]
    .sort((a, b) => a.day.localeCompare(b.day) || ("holiday" in a ? -1 : 0) - ("holiday" in b ? -1 : 0))
    .slice(0, UPCOMING_COUNT);
  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          <button
            type="button"
            className="widget-header-button"
            onClick={() => onOpenCalendar()}
            title={t("calendar")}
            aria-label={t("calendar")}
          >
            <ArrowRightIcon />
          </button>
        }
      />
      {events && (
        <div className="widget-scroll">
          <h3 className="widget-subtitle">{t("calendarToday")}</h3>
          {todays.length > 0 || todaysHolidays.length > 0 ? (
            <ul className="widget-list">
              {todaysHolidays.map((holiday) => (
                <HolidayRow
                  key={`${holiday.region}:${holiday.name}`}
                  holiday={holiday}
                  when={t(holiday.optional ? "holidayOptionalShort" : "holiday")}
                  dim={dimOptional && holiday.optional}
                  onOpen={() => onOpenCalendar(today)}
                />
              ))}
              {todays.map((event) => (
                <EventRow
                  key={occurrenceKey(event)}
                  event={event}
                  when={formatEventWhen(event)}
                  onOpen={() => onOpenCalendar(today)}
                />
              ))}
            </ul>
          ) : (
            <p className="widget-empty settings-description">{t("widgetAgendaTodayEmpty")}</p>
          )}
          {upcoming.length > 0 && (
            <>
              <h3 className="widget-subtitle">{t("widgetAgendaUpcoming")}</h3>
              <ul className="widget-list">
                {upcoming.map((item) =>
                  "holiday" in item ? (
                    <HolidayRow
                      key={`${item.holiday.region}:${item.day}:${item.holiday.name}`}
                      holiday={item.holiday}
                      when={formatShortDay(item.day)}
                      dim={dimOptional && item.holiday.optional}
                      onOpen={() => onOpenCalendar(item.day)}
                    />
                  ) : (
                    <EventRow
                      key={occurrenceKey(item.event)}
                      event={item.event}
                      when={formatShortDay(item.day)}
                      onOpen={() => onOpenCalendar(item.day)}
                    />
                  ),
                )}
              </ul>
            </>
          )}
        </div>
      )}
    </>
  );
}
