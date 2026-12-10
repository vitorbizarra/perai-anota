import { useEffect, useRef, useState, type FormEvent } from "react";

import type { CalendarEvent, EventFields, Recurrence, Scope } from "../api/events";
import { WORKSPACE_COLORS } from "../api/workspaces";
import { format, t, type MessageKey } from "../i18n";
import {
  CalendarIcon,
  CheckIcon,
  ChevronIcon,
  ChevronLeftIcon,
  CloseIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { addDays, daysBetween, formatEventTime, formatShortDay } from "./calendarDates";
import {
  endTimeAfter,
  getCalendarPreferences,
  minutesBetween,
  reminderLabel,
  reminderMinutes,
  REMINDERS,
  suggestedStartTime,
} from "./calendarPreferences";
import { isContiguous } from "./daySelection";
import { RecurrenceField, recurrenceError } from "./RecurrenceField";

interface EventDialogProps {
  /** The event being edited, or null to create one on `dates`. */
  event: CalendarEvent | null;
  /**
   * Days chosen for a new event (YYYY-MM-DD, in order). Days in a row make
   * one event over all of them; days apart make the same event on each one.
   */
  dates: readonly string[];
  /**
   * For days apart, `fields` holds the first day: the caller creates one per
   * day. For an occurrence of a repeating event, `scope` says which ones.
   */
  onSubmit: (fields: EventFields, scope?: Scope) => void;
  onDelete?: (scope?: Scope) => void;
  onCancel: () => void;
}

/** A change to a repeating event waiting for the user to say which occurrences. */
type Asking = { action: "save"; fields: EventFields; ruleChanged: boolean } | { action: "delete" };

/** Creates or edits a calendar event, in the style of the workspace dialog. */
export function EventDialog({ event, dates, onSubmit, onDelete, onCancel }: EventDialogProps) {
  const creating = event === null;
  /** A new event on days apart: one per day, so there are no dates to pick. */
  const separateDays = creating && dates.length > 1 && !isContiguous(dates);
  const [title, setTitle] = useState(event?.title ?? "");
  const [startDate, setStartDate] = useState(event?.startDate ?? dates[0]);
  const [endDate, setEndDate] = useState(separateDays ? dates[0] : (event?.endDate ?? dates[dates.length - 1]));
  // A new event starts as the calendar settings say: all day, or timed from
  // the suggested hour for the default length, in the default color.
  const [defaults] = useState(() => {
    const preferences = getCalendarPreferences();
    const start = suggestedStartTime();
    const minutes = preferences.defaultDuration === "allDay" ? 60 : Number(preferences.defaultDuration);
    return {
      timed: preferences.defaultDuration !== "allDay",
      start,
      end: endTimeAfter(start, minutes),
      color: preferences.defaultColor,
      reminder: reminderMinutes(preferences.defaultReminder),
    };
  });
  const [timed, setTimed] = useState(event ? Boolean(event.startTime) : defaults.timed);
  const [startTime, setStartTime] = useState(event?.startTime ?? defaults.start);
  const [endTime, setEndTime] = useState(event ? (event.endTime ?? "") : defaults.end);
  const [color, setColor] = useState(event ? event.color : defaults.color);
  const [reminder, setReminder] = useState<number | null>(event ? event.reminder : defaults.reminder);
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [recurrence, setRecurrence] = useState<Recurrence | null>(event?.recurrence ?? null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const repeating = Boolean(event?.recurrence);

  // YYYY-MM-DD and HH:MM compare like the days and times they hold.
  const endBeforeStart =
    endDate < startDate || (timed && endDate === startDate && endTime !== "" && endTime < startTime);
  const valid =
    title.trim() !== "" &&
    startDate !== "" &&
    endDate !== "" &&
    (!timed || startTime !== "") &&
    !endBeforeStart &&
    recurrenceError(recurrence, startDate) === null;

  /**
   * Moving the start time on one day moves the end time too, so the event
   * keeps its length (within the day).
   */
  const changeStartTime = (next: string) => {
    if (next && startTime && endTime && startDate === endDate) {
      const length = minutesBetween(startTime, endTime);
      if (length > 0) setEndTime(endTimeAfter(next, length));
    }
    setStartTime(next);
  };

  /** Moving the start moves the end too, so the event keeps its length. */
  const changeStartDate = (next: string) => {
    if (next && startDate && endDate) setEndDate(addDays(endDate, daysBetween(startDate, next)));
    setStartDate(next);
  };

  const handleSubmit = (formEvent: FormEvent) => {
    formEvent.preventDefault();
    if (!valid) return;
    const fields: EventFields = {
      title: title.trim(),
      startDate,
      endDate,
      startTime: timed ? startTime : null,
      endTime: timed && endTime ? endTime : null,
      notes,
      color,
      recurrence: separateDays ? null : recurrence,
      reminder,
    };
    if (repeating) {
      const ruleChanged = JSON.stringify(recurrence) !== JSON.stringify(event?.recurrence);
      setAsking({ action: "save", fields, ruleChanged });
    } else {
      onSubmit(fields);
    }
  };

  const handleDelete = () => {
    if (repeating) setAsking({ action: "delete" });
    else onDelete?.();
  };

  const choose = (scope: Scope) => {
    if (asking?.action === "save") onSubmit(asking.fields, scope);
    else if (asking?.action === "delete") onDelete?.(scope);
  };

  return (
    <Dialog
      title={creating ? t("newEvent") : t("editEvent")}
      icon={creating ? <CalendarIcon /> : <PencilIcon />}
      className="event-dialog"
      // Escape steps back from the question first.
      onClose={() => (asking ? setAsking(null) : onCancel())}
    >
      <form className="dialog-form event-form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field-label">{t("eventTitleLabel")}</span>
          <input
            className="input"
            value={title}
            autoFocus
            placeholder={t("eventTitlePlaceholder")}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <div className="field">
          <span className="field-label" id="event-when-label">
            {t("eventWhenLabel")}
          </span>
          <div className="segmented event-when" role="radiogroup" aria-labelledby="event-when-label">
            {([false, true] as const).map((option) => (
              <button
                key={String(option)}
                type="button"
                role="radio"
                aria-checked={timed === option}
                className={timed === option ? "selected" : undefined}
                onClick={() => setTimed(option)}
              >
                {t(option ? "eventTimed" : "calendarAllDay")}
              </button>
            ))}
          </div>
        </div>

        {separateDays ? (
          <div className="field">
            <span className="field-label">{t("eventDaysLabel")}</span>
            <div className="event-days">
              {dates.map((day) => (
                <span key={day} className="event-day-chip">
                  {formatShortDay(day)}
                </span>
              ))}
            </div>
            <span className="settings-description">
              {format("eventSeparateDaysHint", { count: String(dates.length) })}
            </span>
            {timed && (
              <div className="event-form-row event-times">
                <input
                  className="input"
                  type="time"
                  required
                  aria-label={t("eventStartTime")}
                  title={t("eventStartTime")}
                  value={startTime}
                  onChange={(e) => changeStartTime(e.target.value)}
                />
                <input
                  className="input"
                  type="time"
                  aria-label={t("eventEndTime")}
                  title={t("eventEndTime")}
                  aria-invalid={endBeforeStart || undefined}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            )}
            {endBeforeStart && (
              <span className="event-form-error" role="alert">
                {t("eventEndBeforeStart")}
              </span>
            )}
          </div>
        ) : (
          <>
            <div className="field">
              <span className="field-label" id="event-start-label">
                {t("eventStartLabel")}
              </span>
              <div className={timed ? "event-form-row" : "event-form-row single"}>
                <input
                  className="input"
                  type="date"
                  required
                  aria-labelledby="event-start-label"
                  value={startDate}
                  onChange={(e) => changeStartDate(e.target.value)}
                />
                {timed && (
                  <input
                    className="input"
                    type="time"
                    required
                    aria-label={t("eventStartTime")}
                    value={startTime}
                    onChange={(e) => changeStartTime(e.target.value)}
                  />
                )}
              </div>
            </div>

            <div className="field">
              <span className="field-label" id="event-end-label">
                {t("eventEndLabel")}
              </span>
              <div className={timed ? "event-form-row" : "event-form-row single"}>
                <input
                  className="input"
                  type="date"
                  required
                  aria-labelledby="event-end-label"
                  min={startDate}
                  aria-invalid={endDate < startDate || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
                {timed && (
                  <input
                    className="input"
                    type="time"
                    aria-label={t("eventEndTime")}
                    aria-invalid={(endDate === startDate && endBeforeStart) || undefined}
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                )}
              </div>
              {endBeforeStart && (
                <span className="event-form-error" role="alert">
                  {t("eventEndBeforeStart")}
                </span>
              )}
            </div>
          </>
        )}

        <div className="field">
          <span className="field-label" id="event-reminder-label">
            {t("eventReminderLabel")}
          </span>
          <span className="select">
            <select
              aria-labelledby="event-reminder-label"
              value={reminder === null ? "none" : String(reminder)}
              onChange={(e) => setReminder(e.target.value === "none" ? null : Number(e.target.value))}
            >
              {/* An event's own reminder, set over MCP, may not be one of the choices. */}
              {reminder !== null && !REMINDERS.includes(String(reminder) as (typeof REMINDERS)[number]) && (
                <option value={String(reminder)}>{reminderLabel(reminder, timed)}</option>
              )}
              {REMINDERS.map((option) => (
                <option key={option} value={option}>
                  {reminderLabel(reminderMinutes(option), timed)}
                </option>
              ))}
            </select>
            <ChevronIcon expanded />
          </span>
          {reminder !== null && !timed && (
            <span className="settings-description">
              {format("eventReminderAllDayHint", { time: formatEventTime("09:00") })}
            </span>
          )}
        </div>

        <div className="field">
          <span className="field-label" id="event-color-label">
            {t("eventColorLabel")}
          </span>
          <div className="color-swatches" role="radiogroup" aria-labelledby="event-color-label">
            <button
              type="button"
              role="radio"
              aria-checked={color === null}
              aria-label={t("eventColorDefault")}
              title={t("eventColorDefault")}
              className="color-swatch"
              style={{ background: "var(--accent)", color: "var(--accent-contrast)" }}
              onClick={() => setColor(null)}
            >
              {color === null && <CheckIcon />}
            </button>
            {Object.entries(WORKSPACE_COLORS).map(([key, value]) => {
              const label = t(`color_${key}` as MessageKey);
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={key === color}
                  aria-label={label}
                  title={label}
                  className="color-swatch"
                  style={{ background: value }}
                  onClick={() => setColor(key)}
                >
                  {key === color && <CheckIcon />}
                </button>
              );
            })}
          </div>
        </div>

        {!separateDays && (
          <RecurrenceField value={recurrence} startDate={startDate} onChange={setRecurrence} />
        )}

        <label className="field">
          <span className="field-label">{t("eventNotesLabel")}</span>
          <textarea
            className="input event-notes"
            rows={3}
            value={notes}
            placeholder={t("eventNotesPlaceholder")}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {asking ? (
          <ScopeQuestion
            action={asking.action}
            // A new rule does not fit a single occurrence.
            allowSingle={asking.action === "delete" || !asking.ruleChanged}
            onChoose={choose}
            onBack={() => setAsking(null)}
          />
        ) : (
        <div className="dialog-footer dialog-footer-inline">
          {onDelete && (
            <button type="button" className="button event-delete" onClick={handleDelete}>
              <TrashIcon />
              {t("deleteEvent")}
            </button>
          )}
          <button type="button" className="button" onClick={onCancel}>
            <CloseIcon />
            {t("cancel")}
          </button>
          <button type="submit" className="button primary" disabled={!valid}>
            {creating ? <PlusIcon /> : <CheckIcon />}
            {creating ? t("create") : t("save")}
          </button>
        </div>
        )}
      </form>
    </Dialog>
  );
}

const SCOPES: { scope: Scope; title: MessageKey; description: MessageKey }[] = [
  { scope: "single", title: "scopeSingle", description: "scopeSingleDescription" },
  { scope: "following", title: "scopeFollowing", description: "scopeFollowingDescription" },
  { scope: "all", title: "scopeAll", description: "scopeAllDescription" },
];

/**
 * In place of the footer, for a repeating event: which occurrences a change
 * or a deletion is for.
 */
function ScopeQuestion(props: {
  action: "save" | "delete";
  allowSingle: boolean;
  onChoose: (scope: Scope) => void;
  onBack: () => void;
}) {
  const { action, allowSingle, onChoose, onBack } = props;
  const ref = useRef<HTMLDivElement>(null);
  // It shows at the bottom of a dialog that may scroll.
  useEffect(() => ref.current?.scrollIntoView({ block: "nearest" }), []);
  return (
    <div ref={ref} className="event-scope" role="group" aria-labelledby="event-scope-title">
      <span className="field-label" id="event-scope-title">
        {t(action === "save" ? "scopeSaveTitle" : "scopeDeleteTitle")}
      </span>
      <div className="setting-rows">
        {SCOPES.filter((option) => allowSingle || option.scope !== "single").map((option, index) => (
          <button
            key={option.scope}
            type="button"
            className={`setting-row choice-row${action === "delete" ? " danger" : ""}`}
            autoFocus={index === 0}
            onClick={() => onChoose(option.scope)}
          >
            <span className="setting-row-text">
              <span className="setting-row-title">{t(option.title)}</span>
              <span className="settings-description">{t(option.description)}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="dialog-footer dialog-footer-inline">
        <button type="button" className="button" onClick={onBack}>
          <ChevronLeftIcon />
          {t("back")}
        </button>
      </div>
    </div>
  );
}
