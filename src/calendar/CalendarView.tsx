import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import {
  createEvent,
  deleteEvent,
  listEvents,
  updateEvent,
  type CalendarEvent,
  type EventFields,
} from "../api/events";
import { WORKSPACE_COLORS } from "../api/workspaces";
import { useDateFormats } from "../dateFormats";
import { format, t } from "../i18n";
import { CalendarIcon, ChevronIcon, ChevronLeftIcon, PlusIcon, UndoIcon } from "../sidebar/icons";
import type { Notice } from "../ui/Toast";
import {
  addDays,
  formatDayTitle,
  formatEventTime,
  formatEventWhen,
  formatMonthTitle,
  isMultiDay,
  monthGrid,
  parseIsoDate,
  toIsoDate,
  todayIso,
  weekdayNames,
} from "./calendarDates";
import { EventDialog } from "./EventDialog";

/** Events shown in a day cell before "+N more". */
const MAX_CHIPS = 3;

interface CalendarViewProps {
  workspaceId: number;
  workspaceName: string;
  onError: (err: unknown) => void;
  onNotice: (notice: Notice) => void;
}

/** What the event dialog is doing, if it is open. */
type Editing = { kind: "create"; date: string } | { kind: "edit"; event: CalendarEvent };

/**
 * Order of the events on one day: those taking several days first, so their
 * bars tend to line up from day to day, then whole-day events, then by time.
 */
function compareOnDay(a: CalendarEvent, b: CalendarEvent): number {
  const rank = (event: CalendarEvent) => (isMultiDay(event) ? 0 : event.startTime ? 2 : 1);
  return (
    rank(a) - rank(b) ||
    a.startDate.localeCompare(b.startDate) ||
    b.endDate.localeCompare(a.endDate) ||
    (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
    a.id - b.id
  );
}

/** Inline style giving an event its color, read by the chip and agenda CSS. */
function eventStyle(event: CalendarEvent): CSSProperties {
  const color = event.color ? WORKSPACE_COLORS[event.color] : undefined;
  return { "--event-color": color ?? "var(--accent)" } as CSSProperties;
}

/** The calendar page: a month of events, and the agenda of the chosen day. */
export function CalendarView({ workspaceId, workspaceName, onError, onNotice }: CalendarViewProps) {
  const [selected, setSelected] = useState(todayIso);
  const [month, setMonth] = useState(() => {
    const today = new Date();
    return { year: today.getFullYear(), month: today.getMonth() };
  });
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Re-render times when the hour format changes.
  useDateFormats();

  const days = useMemo(() => monthGrid(month.year, month.month), [month]);
  const from = toIsoDate(days[0]);
  const to = toIsoDate(days[days.length - 1]);

  const reload = useCallback(() => {
    listEvents(workspaceId, from, to).then(setEvents).catch(onError);
  }, [workspaceId, from, to, onError]);

  useEffect(reload, [reload]);

  /** Each day on screen with the events taking place on it. */
  const eventsByDay = useMemo(() => {
    const byDay = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      // Only the days on screen: an event may start before or end after them.
      const last = event.endDate < to ? event.endDate : to;
      for (let day = event.startDate > from ? event.startDate : from; day <= last; day = addDays(day, 1)) {
        const list = byDay.get(day);
        if (list) list.push(event);
        else byDay.set(day, [event]);
      }
    }
    for (const list of byDay.values()) list.sort(compareOnDay);
    return byDay;
  }, [events, from, to]);

  /** Selects a day, showing its month if it is outside the one on screen. */
  const selectDay = (iso: string) => {
    setSelected(iso);
    const date = parseIsoDate(iso);
    if (date.getFullYear() !== month.year || date.getMonth() !== month.month) {
      setMonth({ year: date.getFullYear(), month: date.getMonth() });
    }
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(month.year, month.month + delta, 1);
    setMonth({ year: next.getFullYear(), month: next.getMonth() });
  };

  const handleSubmit = async (fields: EventFields) => {
    if (!editing) return;
    try {
      if (editing.kind === "create") await createEvent(workspaceId, fields);
      else await updateEvent(editing.event.id, fields);
      setEditing(null);
      selectDay(fields.startDate);
      reload();
    } catch (err) {
      onError(err);
    }
  };

  /** Deletes at once and offers to undo, which creates the event again. */
  const handleDelete = async (event: CalendarEvent) => {
    try {
      await deleteEvent(event.id);
      setEditing(null);
      reload();
      onNotice({
        kind: "info",
        text: format("eventDeleted", { title: event.title || t("untitledEvent") }),
        action: {
          label: t("undo"),
          icon: <UndoIcon />,
          onAction: () => {
            createEvent(event.workspaceId, event).then(reload).catch(onError);
          },
        },
      });
    } catch (err) {
      onError(err);
    }
  };

  const today = todayIso();
  const selectedEvents = eventsByDay.get(selected) ?? [];

  return (
    <div className="calendar">
      <header className="calendar-header">
        <div className="calendar-heading">
          <h1 className="calendar-title">{formatMonthTitle(month.year, month.month)}</h1>
          <p className="settings-description">{format("homeWorkspace", { workspace: workspaceName })}</p>
        </div>
        <div className="calendar-controls">
          <button type="button" className="button" onClick={() => selectDay(today)}>
            {t("calendarToday")}
          </button>
          <div className="calendar-step">
            <button
              type="button"
              className="icon-button"
              onClick={() => shiftMonth(-1)}
              aria-label={t("calendarPreviousMonth")}
              title={t("calendarPreviousMonth")}
            >
              <ChevronLeftIcon />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() => shiftMonth(1)}
              aria-label={t("calendarNextMonth")}
              title={t("calendarNextMonth")}
            >
              <ChevronIcon expanded={false} />
            </button>
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => setEditing({ kind: "create", date: selected })}
          >
            <PlusIcon />
            {t("newEvent")}
          </button>
        </div>
      </header>

      <div className="calendar-body">
        <div className="calendar-month" role="grid" aria-label={formatMonthTitle(month.year, month.month)}>
          <div className="calendar-weekdays" role="row">
            {weekdayNames().map((name) => (
              <span key={name} role="columnheader">
                {name}
              </span>
            ))}
          </div>
          <div className="calendar-days">
            {days.map((day, index) => {
              const iso = toIsoDate(day);
              const weekStart = index % 7 === 0;
              const dayEvents = eventsByDay.get(iso) ?? [];
              const hidden = dayEvents.length - MAX_CHIPS;
              const className = [
                "calendar-day",
                day.getMonth() !== month.month && "outside",
                iso === today && "today",
                iso === selected && "selected",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <div
                  key={iso}
                  role="gridcell"
                  aria-selected={iso === selected}
                  className={className}
                  onClick={() => selectDay(iso)}
                  onDoubleClick={() => setEditing({ kind: "create", date: iso })}
                >
                  <button
                    type="button"
                    className="calendar-day-number"
                    aria-label={formatDayTitle(iso)}
                    aria-current={iso === today ? "date" : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectDay(iso);
                    }}
                  >
                    {day.getDate()}
                  </button>
                  {dayEvents.slice(0, hidden > 0 ? MAX_CHIPS - 1 : MAX_CHIPS).map((event) => {
                    const title = event.title || t("untitledEvent");
                    const multiDay = isMultiDay(event);
                    const starts = iso === event.startDate;
                    // A bar over several days names the event where it starts
                    // and again at the start of each week.
                    const labelled = !multiDay || starts || weekStart;
                    const chipClass = [
                      "calendar-chip",
                      (multiDay || !event.startTime) && "all-day",
                      multiDay && "span",
                      multiDay && !starts && "continues-before",
                      multiDay && iso !== event.endDate && "continues-after",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <button
                        key={event.id}
                        type="button"
                        className={chipClass}
                        style={eventStyle(event)}
                        title={`${formatEventWhen(event)} · ${title}`}
                        aria-label={`${title}, ${formatEventWhen(event)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected(iso);
                          setEditing({ kind: "edit", event });
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        {event.startTime && starts && (
                          <span className="calendar-chip-time">{formatEventTime(event.startTime)}</span>
                        )}
                        <span className="calendar-chip-title">{labelled ? title : " "}</span>
                      </button>
                    );
                  })}
                  {hidden > 0 && (
                    <button
                      type="button"
                      className="calendar-more"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectDay(iso);
                      }}
                    >
                      {format("calendarMoreEvents", { count: String(hidden + 1) })}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <aside className="calendar-agenda" aria-live="polite">
          <h2 className="home-section-title">
            <CalendarIcon />
            {formatDayTitle(selected)}
          </h2>
          {selectedEvents.length > 0 ? (
            <div className="setting-rows calendar-agenda-list">
              {selectedEvents.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className="setting-row calendar-agenda-item"
                  style={eventStyle(event)}
                  onClick={() => setEditing({ kind: "edit", event })}
                >
                  <span className="calendar-agenda-bar" aria-hidden="true" />
                  <span className="setting-row-text">
                    <span className="setting-row-title">{event.title || t("untitledEvent")}</span>
                    <span className="settings-description">{formatEventWhen(event)}</span>
                    {event.notes && <span className="calendar-agenda-notes">{event.notes}</span>}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="home-empty settings-description">{t("calendarDayEmpty")}</p>
          )}
          <button
            type="button"
            className="button calendar-agenda-add"
            onClick={() => setEditing({ kind: "create", date: selected })}
          >
            <PlusIcon />
            {t("calendarAddEvent")}
          </button>
        </aside>
      </div>

      {editing && (
        <EventDialog
          key={editing.kind === "edit" ? editing.event.id : `new:${editing.date}`}
          event={editing.kind === "edit" ? editing.event : null}
          date={editing.kind === "edit" ? editing.event.startDate : editing.date}
          onSubmit={(fields) => void handleSubmit(fields)}
          onDelete={editing.kind === "edit" ? () => void handleDelete(editing.event) : undefined}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
