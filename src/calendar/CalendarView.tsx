import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type TouchEvent,
} from "react";

import {
  createEvent,
  deleteEvent,
  listEvents,
  occurrenceKey,
  updateEvent,
  type CalendarEvent,
  type EventFields,
  type Scope,
} from "../api/events";
import { WORKSPACE_COLORS } from "../api/workspaces";
import { useDateFormats } from "../dateFormats";
import { useWeekStart } from "./weekStartPreference";
import { format, t, type MessageKey } from "../i18n";
import {
  BellIcon,
  CalendarIcon,
  ChevronIcon,
  ChevronLeftIcon,
  ClockIcon,
  CloseIcon,
  DensityIcon,
  PlusIcon,
  UndoIcon,
} from "../sidebar/icons";
import type { Notice } from "../ui/Toast";
import { isoWeekNumber, reminderLabel, useCalendarPreferences } from "./calendarPreferences";
import { useDimOptionalHolidays, useHolidayRegions, useShownHolidays } from "./holidayPreferences";
import { recurrenceSummary } from "./RecurrenceField";
import type { Holiday } from "./holidays";
import {
  addDays,
  daysBetween,
  formatDayRange,
  formatDayTitle,
  formatEventTime,
  formatEventWhen,
  formatMonthName,
  formatMonthShort,
  formatMonthTitle,
  formatWeekdayShort,
  isMultiDay,
  monthGrid,
  parseIsoDate,
  toIsoDate,
  todayIso,
  weekdayNames,
} from "./calendarDates";
import { clickDay, isContiguous, singleDay, sortedDays, type DaySelection } from "./daySelection";
import { EventDialog } from "./EventDialog";
import { IS_MOBILE, useNarrow } from "../platform";

/** Events shown in a day cell before "+N more". */
const MAX_CHIPS = 3;

/** On a phone, whether the month shows event names (expanded) or lines. */
const EXPANDED_KEY = "calendarExpanded";
/** How far a finger moves sideways over the month to change it, in pixels. */
const SWIPE_DISTANCE = 60;

/** How far ahead "Upcoming events" looks, and how many it lists. */
const UPCOMING_DAYS = 60;
const UPCOMING_COUNT = 5;

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const TOGGLE_KEY_LABEL = IS_MAC ? "⌘" : "Ctrl";

interface CalendarViewProps {
  /** The day chosen when the calendar opens, YYYY-MM-DD; today by default. */
  initialDay?: string;
  workspaceId: number;
  workspaceName: string;
  /** Changes when another process (e.g. an assistant over MCP) edits the data. */
  revision: number;
  onError: (err: unknown) => void;
  onNotice: (notice: Notice) => void;
}

/** What the event dialog is doing, if it is open. */
type Editing = { kind: "create"; dates: string[] } | { kind: "edit"; event: CalendarEvent };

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

/**
 * A holiday's name, saying when it is only an optional day off and, with
 * several places shown, whose holiday it is.
 */
function holidayLabel(holiday: Holiday, withRegion: boolean): string {
  const notes = [withRegion && t(`region_${holiday.region}`), holiday.optional && t("holidayOptional")].filter(Boolean);
  return notes.length ? `${holiday.name} (${notes.join(", ")})` : holiday.name;
}

/** "No events", "1 event", "3 events", with the given messages. */
function countLabel(count: number, none: MessageKey, one: MessageKey, many: MessageKey): string {
  if (count === 0) return t(none);
  return count === 1 ? t(one) : format(many, { count: String(count) });
}

/** The title of the chosen days: one day, a run of days, or how many. */
function selectionTitle(days: readonly string[]): string {
  if (days.length === 1) return formatDayTitle(days[0]);
  if (isContiguous(days)) return formatDayRange(days[0], days[days.length - 1]);
  return format("calendarDaysSelected", { count: String(days.length) });
}

/** A row's week number (ISO 8601), counted from its Monday. */
function WeekNumber({ days, lastRow }: { days: readonly Date[]; lastRow: boolean }) {
  const monday = days.find((day) => day.getDay() === 1) ?? days[0];
  const week = isoWeekNumber(monday);
  return (
    <div
      role="rowheader"
      className={lastRow ? "calendar-week-number last-row" : "calendar-week-number"}
      title={format("calendarWeekNumber", { week: String(week) })}
    >
      {week}
    </div>
  );
}

/** The calendar page: a month of events, and the agenda of the chosen days. */
export function CalendarView({ initialDay, workspaceId, workspaceName, revision, onError, onNotice }: CalendarViewProps) {
  const [selection, setSelection] = useState<DaySelection>(() => singleDay(initialDay ?? todayIso()));
  const [month, setMonth] = useState(() => {
    const day = parseIsoDate(initialDay ?? todayIso());
    return { year: day.getFullYear(), month: day.getMonth() };
  });
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  /** Events from today on, for "Upcoming events". */
  const [upcoming, setUpcoming] = useState<CalendarEvent[]>([]);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Re-render times when the hour format changes, and weeks when their first day does.
  useDateFormats();
  const weekStart = useWeekStart();

  const days = useMemo(() => monthGrid(month.year, month.month), [month, weekStart]);
  const preferences = useCalendarPreferences();
  /** The weekday columns shown (0 to 6 in the grid's order), without the weekend when it is hidden. */
  const columns = useMemo(
    () =>
      [0, 1, 2, 3, 4, 5, 6].filter((column) => {
        const weekday = days[column].getDay();
        return preferences.weekends !== "hidden" || (weekday !== 0 && weekday !== 6);
      }),
    [days, preferences.weekends],
  );
  /** The grid's columns: the week numbers, then each day, the weekend narrower when asked. */
  const gridColumns = [
    preferences.weekNumbers ? "36px" : "",
    ...columns.map((column) => {
      const weekday = days[column].getDay();
      const narrow = preferences.weekends === "narrow" && (weekday === 0 || weekday === 6);
      return narrow ? "minmax(0, 0.55fr)" : "minmax(0, 1fr)";
    }),
  ]
    .filter(Boolean)
    .join(" ");
  // The panel beside the month: always there, or opened by a click on a day until closed.
  const [panelOpened, setPanelOpened] = useState(false);
  // Phones show the month compact, a line per event, like their own
  // calendars; expanded, the cells grow to name the events.
  const narrow = useNarrow();
  const [expanded, setExpanded] = useState(() => localStorage.getItem(EXPANDED_KEY) === "true");
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const showPanel = preferences.dayPanel === "always" || panelOpened;
  const chosen = useMemo(() => sortedDays(selection), [selection]);
  // Load the days on screen and every chosen day, which may be in other months.
  const gridFirst = toIsoDate(days[0]);
  const gridLast = toIsoDate(days[days.length - 1]);
  const from = chosen[0] < gridFirst ? chosen[0] : gridFirst;
  const to = chosen[chosen.length - 1] > gridLast ? chosen[chosen.length - 1] : gridLast;

  const holidayRegions = useHolidayRegions();
  /** With holidays of several places, each says whose it is. */
  const severalRegions = holidayRegions.length > 1;
  /** Each loaded day with its holidays, named in the app's language. */
  const holidays = useShownHolidays(from, to);
  /** Optional days off in muted text, apart from the holidays. */
  const dimOptional = useDimOptionalHolidays();

  const reload = useCallback(() => {
    listEvents(workspaceId, from, to).then(setEvents).catch(onError);
    const today = todayIso();
    listEvents(workspaceId, today, addDays(today, UPCOMING_DAYS))
      .then((found) => setUpcoming(found.slice(0, UPCOMING_COUNT)))
      .catch(onError);
  }, [workspaceId, from, to, onError]);

  // Also reload after an outside edit, such as an event added by an assistant.
  useEffect(reload, [reload, revision]);

  /** Each loaded day with the events taking place on it. */
  const eventsByDay = useMemo(() => {
    const byDay = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      // Only the loaded days: an event may start before or end after them.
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

  /** Events taking place in the month on screen, for the page subtitle. */
  const monthCount = useMemo(() => {
    const first = toIsoDate(new Date(month.year, month.month, 1));
    const last = toIsoDate(new Date(month.year, month.month + 1, 0));
    return events.filter((event) => event.startDate <= last && event.endDate >= first).length;
  }, [events, month]);

  /**
   * The agenda: the chosen days that have events or holidays, each event
   * listed once, under the first chosen day it takes place on.
   */
  const agenda = useMemo(() => {
    const listed = new Set<string>();
    return chosen.flatMap((day) => {
      const fresh = (eventsByDay.get(day) ?? []).filter((event) => !listed.has(occurrenceKey(event)));
      for (const event of fresh) listed.add(occurrenceKey(event));
      const dayHolidays = holidays.get(day) ?? [];
      return fresh.length > 0 || dayHolidays.length > 0 ? [{ day, events: fresh, holidays: dayHolidays }] : [];
    });
  }, [chosen, eventsByDay, holidays]);

  const showMonthOf = (iso: string) => {
    const date = parseIsoDate(iso);
    if (date.getFullYear() !== month.year || date.getMonth() !== month.month) {
      setMonth({ year: date.getFullYear(), month: date.getMonth() });
    }
  };

  /** Chooses only this day, showing its month. */
  const selectOnly = (iso: string) => {
    setSelection(singleDay(iso));
    showMonthOf(iso);
  };

  /** A click on a day: Ctrl/⌘ adds or removes it, Shift chooses a range. */
  const handleDayClick = (iso: string, event: MouseEvent) => {
    event.stopPropagation();
    const toggle = IS_MAC ? event.metaKey : event.ctrlKey;
    if (!toggle && !event.shiftKey) {
      selectOnly(iso);
      return;
    }
    // Picking several days never jumps to another month under the pointer.
    setSelection((current) => clickDay(current, iso, { toggle, shift: event.shiftKey }));
  };

  /** A click on a day of the month, which also opens the panel when it opens on click. */
  const handleGridDayClick = (iso: string, event: MouseEvent) => {
    if (preferences.dayPanel === "onClick") setPanelOpened(true);
    handleDayClick(iso, event);
  };

  /** Shift + click would otherwise select the text of the days in between. */
  const preventTextSelection = (event: MouseEvent) => {
    if (event.shiftKey || event.ctrlKey || event.metaKey) event.preventDefault();
  };

  // Escape goes back from several days to the last one clicked.
  useEffect(() => {
    if (editing || selection.days.size < 2) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelection((current) => singleDay(current.anchor));
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editing, selection.days.size]);

  const shiftMonth = (delta: number) => {
    const next = new Date(month.year, month.month + delta, 1);
    setMonth({ year: next.getFullYear(), month: next.getMonth() });
  };

  /** Creates the same event on each of several days apart, offering to undo. */
  const createOnEachDay = async (dates: readonly string[], fields: EventFields) => {
    const created = await Promise.all(
      dates.map((day) => createEvent(workspaceId, { ...fields, startDate: day, endDate: day })),
    );
    onNotice({
      kind: "info",
      text: format("eventsCreated", { count: String(created.length) }),
      action: {
        label: t("undo"),
        icon: <UndoIcon />,
        onAction: () => {
          Promise.all(created.map((event) => deleteEvent(event.id)))
            .then(reload)
            .catch(onError);
        },
      },
    });
  };

  const handleSubmit = async (fields: EventFields, scope?: Scope) => {
    if (!editing) return;
    try {
      if (editing.kind === "edit") {
        const target = scope ? { occurrence: editing.event.startDate, scope } : undefined;
        await updateEvent(editing.event.id, fields, target);
        if (!selection.days.has(fields.startDate)) selectOnly(fields.startDate);
      } else if (editing.dates.length > 1 && !isContiguous(editing.dates)) {
        await createOnEachDay(editing.dates, fields);
      } else {
        await createEvent(workspaceId, fields);
        if (!selection.days.has(fields.startDate)) selectOnly(fields.startDate);
      }
      setEditing(null);
    } catch (err) {
      onError(err);
    } finally {
      // Some events may exist even when creating others failed.
      reload();
    }
  };

  /**
   * Deletes at once and offers to undo, which creates the event again. Some
   * occurrences of a repeating event (the user just said which) have no undo.
   */
  const handleDelete = async (event: CalendarEvent, scope?: Scope) => {
    try {
      await deleteEvent(event.id, scope ? { occurrence: event.startDate, scope } : undefined);
      setEditing(null);
      reload();
      if (event.recurrence) return;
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
  const several = chosen.length > 1;
  const todayIndex = days.findIndex((day) => toIsoDate(day) === today);
  /** The weekday column holding today, when today is on screen. */
  const todayColumn = todayIndex < 0 ? -1 : todayIndex % 7;
  const weekdays = weekdayNames();
  const lastWeekFirst = days.length - 7;
  const agendaCount = agenda.reduce((total, group) => total + group.events.length, 0);

  const toggleExpanded = () => {
    setExpanded((current) => {
      localStorage.setItem(EXPANDED_KEY, String(!current));
      return !current;
    });
  };

  // A sideways swipe over the month goes to the next or previous one.
  const handleTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    swipeStart.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const handleTouchEnd = (event: TouchEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) shiftMonth(dx < 0 ? 1 : -1);
  };

  return (
    <div className={narrow ? `calendar ${expanded ? "expanded" : "compact"}` : "calendar"}>
      <header className="calendar-header">
        <div className="calendar-heading">
          <h1 className="calendar-title">
            {formatMonthName(month.year, month.month)}{" "}
            <span className="calendar-title-year">{month.year}</span>
          </h1>
          <p className="settings-description">
            {format("homeWorkspace", { workspace: workspaceName })}
            <span className="calendar-heading-dot" aria-hidden="true">
              ·
            </span>
            {countLabel(monthCount, "calendarMonthEventsNone", "calendarMonthEventsOne", "calendarMonthEventsMany")}
          </p>
        </div>
        <div className="calendar-controls">
          <div className="calendar-nav">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label={t("calendarPreviousMonth")}
              title={t("calendarPreviousMonth")}
            >
              <ChevronLeftIcon />
            </button>
            <button type="button" className="calendar-nav-today" onClick={() => selectOnly(today)}>
              {t("calendarToday")}
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label={t("calendarNextMonth")}
              title={t("calendarNextMonth")}
            >
              <ChevronIcon expanded={false} />
            </button>
          </div>
          {narrow && (
            <button
              type="button"
              className={expanded ? "button calendar-density active" : "button calendar-density"}
              aria-pressed={expanded}
              onClick={toggleExpanded}
              aria-label={t("calendarShowEventNames")}
              title={t("calendarShowEventNames")}
            >
              <DensityIcon />
            </button>
          )}
          <button
            type="button"
            className="button primary"
            onClick={() => setEditing({ kind: "create", dates: chosen })}
          >
            <PlusIcon />
            {t("newEvent")}
          </button>
        </div>
      </header>

      <div className={showPanel ? "calendar-body" : "calendar-body no-panel"}>
        <div
          className="calendar-month"
          role="grid"
          aria-multiselectable="true"
          aria-label={formatMonthTitle(month.year, month.month)}
          style={{ "--calendar-columns": gridColumns } as CSSProperties}
          onTouchStart={IS_MOBILE ? handleTouchStart : undefined}
          onTouchEnd={IS_MOBILE ? handleTouchEnd : undefined}
        >
          <div className="calendar-weekdays" role="row">
            {preferences.weekNumbers && (
              <span role="columnheader" className="calendar-week-head" title={t("calendarWeekNumbersTitle")}>
                {t("calendarWeekShort")}
              </span>
            )}
            {columns.map((column) => (
              <span key={column} role="columnheader" className={column === todayColumn ? "today" : undefined}>
                {weekdays[column]}
              </span>
            ))}
          </div>
          <div className="calendar-days">
            {Array.from({ length: days.length / 7 }, (_, row) => row * 7).flatMap((weekFirst) => [
              preferences.weekNumbers && (
                <WeekNumber
                  key={`week:${weekFirst}`}
                  days={days.slice(weekFirst, weekFirst + 7)}
                  lastRow={weekFirst === lastWeekFirst}
                />
              ),
              ...columns.map((column, position) => {
                const index = weekFirst + column;
                const day = days[index];
                const iso = toIsoDate(day);
                const weekStart = position === 0;
                const lastColumn = position === columns.length - 1;
                const lastRow = weekFirst === lastWeekFirst;
                const outside = day.getMonth() !== month.month;
                if (outside && preferences.outsideDays === "blank") {
                  return (
                    <div
                      key={iso}
                      role="gridcell"
                      aria-hidden="true"
                      className={["calendar-day outside blank", lastColumn && "last-column", lastRow && "last-row"]
                        .filter(Boolean)
                        .join(" ")}
                    />
                  );
                }
                /** The days shown before and after this one in its row, if any. */
                const previousIso = position > 0 ? toIsoDate(days[weekFirst + columns[position - 1]]) : null;
                const nextIso = lastColumn ? null : toIsoDate(days[weekFirst + columns[position + 1]]);
                const weekday = day.getDay();
                const isSelected = selection.days.has(iso);
                const dayEvents = eventsByDay.get(iso) ?? [];
                const dayHolidays = holidays.get(iso) ?? [];
                // A holiday's line takes the place of one event, on every day of
                // its week, so bars over several days stay in line.
                const weekHasHoliday = columns.some((other) => holidays.has(toIsoDate(days[weekFirst + other])));
                const maxChips = weekHasHoliday ? MAX_CHIPS - 1 : MAX_CHIPS;
                const hidden = dayEvents.length - maxChips;
                const className = [
                  "calendar-day",
                  outside && "outside",
                  preferences.weekends !== "plain" && (weekday === 0 || weekday === 6) && "weekend",
                  lastColumn && "last-column",
                  lastRow && "last-row",
                  dayHolidays.some((holiday) => !holiday.optional || !dimOptional) && "holiday",
                  iso === today && "today",
                  isSelected && "selected",
                  // Chosen neighbors join into one highlighted block.
                  isSelected && previousIso !== null && selection.days.has(previousIso) && "joins-before",
                  isSelected && nextIso !== null && selection.days.has(nextIso) && "joins-after",
                  isSelected && index >= 7 && selection.days.has(addDays(iso, -7)) && "joins-above",
                  isSelected && index < days.length - 7 && selection.days.has(addDays(iso, 7)) && "joins-below",
                  several && iso === selection.anchor && "anchor",
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <div
                    key={iso}
                    role="gridcell"
                    aria-selected={isSelected}
                    className={className}
                    onMouseDown={preventTextSelection}
                    onClick={(e) => handleGridDayClick(iso, e)}
                    onDoubleClick={() => setEditing({ kind: "create", dates: [iso] })}
                  >
                    <div className="calendar-day-head">
                      <button
                        type="button"
                        className="calendar-day-number"
                        aria-label={formatDayTitle(iso)}
                        aria-current={iso === today ? "date" : undefined}
                        onClick={(e) => handleGridDayClick(iso, e)}
                      >
                        {day.getDate()}
                      </button>
                      <button
                        type="button"
                        className="calendar-day-add"
                        aria-label={format("calendarAddEventOn", { day: formatDayTitle(iso) })}
                        title={format("calendarAddEventOn", { day: formatDayTitle(iso) })}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing({ kind: "create", dates: [iso] });
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <PlusIcon />
                      </button>
                    </div>
                    {weekHasHoliday && dayHolidays.length === 0 && (
                      <span className="calendar-holiday" aria-hidden="true">
                        {" "}
                      </span>
                    )}
                    {dayHolidays.length > 0 && (
                      <span
                        className={`calendar-holiday${dimOptional && dayHolidays.every((h) => h.optional) ? " optional" : ""}`}
                        title={dayHolidays.map((holiday) => holidayLabel(holiday, severalRegions)).join("\n")}
                      >
                        {/* A holiday of both places, such as Christmas, shows once. */}
                        {[...new Set(dayHolidays.map((holiday) => holiday.name))].join(" · ")}
                      </span>
                    )}
                    {dayEvents.slice(0, hidden > 0 ? maxChips - 1 : maxChips).map((event) => {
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
                          key={occurrenceKey(event)}
                          type="button"
                          className={chipClass}
                          style={eventStyle(event)}
                          title={`${formatEventWhen(event)} · ${title}`}
                          aria-label={`${title}, ${formatEventWhen(event)}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!selection.days.has(iso)) setSelection(singleDay(iso));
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
                        onMouseDown={preventTextSelection}
                        onClick={(e) => {
                          // The panel lists the events that do not fit, so it opens even when hidden.
                          setPanelOpened(true);
                          handleDayClick(iso, e);
                        }}
                      >
                        {format("calendarMoreEvents", { count: String(hidden + 1) })}
                      </button>
                    )}
                  </div>
                );
                }),
            ])}
          </div>
        </div>

        {showPanel && (
          <aside className="calendar-agenda" aria-live="polite">
            <div className="calendar-agenda-card">
              <header className="calendar-agenda-header">
                {several ? (
                  <span className="calendar-date-tile">
                    <span className="calendar-date-tile-top">{t("calendarDaysUnit")}</span>
                    <span className="calendar-date-tile-day">{chosen.length}</span>
                  </span>
                ) : (
                  <span className="calendar-date-tile">
                    <span className="calendar-date-tile-top">{formatWeekdayShort(chosen[0])}</span>
                    <span className="calendar-date-tile-day">{parseIsoDate(chosen[0]).getDate()}</span>
                  </span>
                )}
                <div className="calendar-agenda-heading">
                  <h2>{selectionTitle(chosen)}</h2>
                  <span className="settings-description">
                    {countLabel(agendaCount, "calendarEventsNone", "calendarEventsOne", "calendarEventsMany")}
                  </span>
                </div>
                {several && (
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => setSelection((current) => singleDay(current.anchor))}
                    aria-label={t("calendarClearSelection")}
                    title={`${t("calendarClearSelection")} (Esc)`}
                  >
                    <CloseIcon />
                  </button>
                )}
                {!several && preferences.dayPanel !== "always" && (
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => setPanelOpened(false)}
                    aria-label={t("calendarClosePanel")}
                    title={t("calendarClosePanel")}
                  >
                    <CloseIcon />
                  </button>
                )}
              </header>

              {agenda.length > 0 ? (
                agenda.map(({ day, events: dayEvents, holidays: dayHolidays }) => (
                  <section key={day} className="calendar-agenda-group">
                    {several && <h3 className="calendar-agenda-day">{formatDayTitle(day)}</h3>}
                    {dayHolidays.map((holiday) => (
                      <div
                        key={`${holiday.region}:${holiday.name}`}
                        className={`calendar-agenda-item calendar-agenda-holiday${dimOptional && holiday.optional ? " optional" : ""}`}
                      >
                        <span className="calendar-agenda-time">
                          <strong>{t(holiday.optional ? "holidayOptionalShort" : "holiday")}</strong>
                        </span>
                        <span className="calendar-agenda-bar" aria-hidden="true" />
                        <span className="calendar-agenda-text">
                          <span className="calendar-agenda-title">{holiday.name}</span>
                          {severalRegions && (
                            <span className="settings-description">{t(`region_${holiday.region}`)}</span>
                          )}
                        </span>
                      </div>
                    ))}
                    {dayEvents.map((event) => (
                      <button
                        key={occurrenceKey(event)}
                        type="button"
                        className="calendar-agenda-item"
                        style={eventStyle(event)}
                        onClick={() => setEditing({ kind: "edit", event })}
                      >
                        <span className="calendar-agenda-time">
                          {isMultiDay(event) ? (
                            <strong>
                              {format("calendarDaysCount", { count: String(daysBetween(event.startDate, event.endDate) + 1) })}
                            </strong>
                          ) : event.startTime ? (
                            <>
                              <strong>{formatEventTime(event.startTime)}</strong>
                              {event.endTime && <span>{formatEventTime(event.endTime)}</span>}
                            </>
                          ) : (
                            <strong>{t("calendarAllDay")}</strong>
                          )}
                        </span>
                        <span className="calendar-agenda-bar" aria-hidden="true" />
                        <span className="calendar-agenda-text">
                          <span className="calendar-agenda-title">{event.title || t("untitledEvent")}</span>
                          {isMultiDay(event) && (
                            <span className="settings-description">{formatEventWhen(event)}</span>
                          )}
                          {event.recurrence && (
                            <span className="settings-description">{recurrenceSummary(event.recurrence)}</span>
                          )}
                          {event.reminder !== null && (
                            <span className="settings-description calendar-agenda-reminder">
                              <BellIcon />
                              {reminderLabel(event.reminder, Boolean(event.startTime))}
                            </span>
                          )}
                          {event.notes && <span className="calendar-agenda-notes">{event.notes}</span>}
                        </span>
                      </button>
                    ))}
                  </section>
                ))
              ) : (
                <div className="calendar-agenda-empty">
                  <span className="icon-tile">
                    <CalendarIcon />
                  </span>
                  <span className="settings-description">
                    {t(several ? "calendarSelectionEmpty" : "calendarDayEmpty")}
                  </span>
                </div>
              )}

              <button
                type="button"
                className="button calendar-agenda-add"
                onClick={() => setEditing({ kind: "create", dates: chosen })}
              >
                <PlusIcon />
                {t("calendarAddEvent")}
              </button>
            </div>

            <section className="calendar-upcoming">
              <h2 className="home-section-title">
                <ClockIcon />
                {t("calendarUpcoming")}
              </h2>
              {upcoming.length > 0 ? (
                <div className="calendar-upcoming-list">
                  {upcoming.map((event) => {
                    // An event that began earlier is shown on today.
                    const shownDay = event.startDate < today ? today : event.startDate;
                    return (
                      <button
                        key={occurrenceKey(event)}
                        type="button"
                        className="calendar-upcoming-item"
                        style={eventStyle(event)}
                        onClick={() => selectOnly(shownDay)}
                      >
                        <span className="calendar-date-tile small">
                          <span className="calendar-date-tile-top">{formatMonthShort(shownDay)}</span>
                          <span className="calendar-date-tile-day">{parseIsoDate(shownDay).getDate()}</span>
                        </span>
                        <span className="calendar-agenda-text">
                          <span className="calendar-agenda-title">{event.title || t("untitledEvent")}</span>
                          <span className="settings-description">{formatEventWhen(event)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="home-empty settings-description">{t("calendarUpcomingEmpty")}</p>
              )}
            </section>

            <div className="calendar-hints settings-description">
              <span>
                <kbd>{TOGGLE_KEY_LABEL}</kbd> {t("calendarHintToggle")}
              </span>
              <span>
                <kbd>Shift</kbd> {t("calendarHintRange")}
              </span>
            </div>
          </aside>
        )}
      </div>

      {editing && (
        <EventDialog
          key={editing.kind === "edit" ? occurrenceKey(editing.event) : `new:${editing.dates.join(",")}`}
          event={editing.kind === "edit" ? editing.event : null}
          dates={editing.kind === "edit" ? [editing.event.startDate] : editing.dates}
          onSubmit={(fields, scope) => void handleSubmit(fields, scope)}
          onDelete={editing.kind === "edit" ? (scope) => void handleDelete(editing.event, scope) : undefined}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
