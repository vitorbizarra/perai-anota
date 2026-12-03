import { useEffect, useState, type CSSProperties } from "react";

import { listEvents, occurrenceKey, type CalendarEvent } from "../../api/events";
import { WORKSPACE_COLORS } from "../../api/workspaces";
import { addDays, formatEventWhen, formatShortDay } from "../../calendar/calendarDates";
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

/** Today's events, then the next ones. */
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

  const info = WIDGET_INFO[widget.kind];
  const todays = (events ?? []).filter((event) => event.startDate <= today).sort(byTime);
  const upcoming = (events ?? []).filter((event) => event.startDate > today).slice(0, UPCOMING_COUNT);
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
          {todays.length > 0 ? (
            <ul className="widget-list">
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
                {upcoming.map((event) => (
                  <EventRow
                    key={occurrenceKey(event)}
                    event={event}
                    when={formatShortDay(event.startDate)}
                    onOpen={() => onOpenCalendar(event.startDate)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </>
  );
}
