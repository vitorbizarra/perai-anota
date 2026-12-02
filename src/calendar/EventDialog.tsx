import { useState, type FormEvent } from "react";

import type { CalendarEvent, EventFields } from "../api/events";
import { WORKSPACE_COLORS } from "../api/workspaces";
import { t, type MessageKey } from "../i18n";
import { CalendarIcon, CheckIcon, CloseIcon, PencilIcon, PlusIcon, TrashIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { addDays, daysBetween } from "./calendarDates";

interface EventDialogProps {
  /** The event being edited, or null to create one on `date`. */
  event: CalendarEvent | null;
  /** Day a new event starts on (YYYY-MM-DD). */
  date: string;
  onSubmit: (fields: EventFields) => void;
  onDelete?: () => void;
  onCancel: () => void;
}

/** Creates or edits a calendar event, in the style of the workspace dialog. */
export function EventDialog({ event, date, onSubmit, onDelete, onCancel }: EventDialogProps) {
  const creating = event === null;
  const [title, setTitle] = useState(event?.title ?? "");
  const [startDate, setStartDate] = useState(event?.startDate ?? date);
  const [endDate, setEndDate] = useState(event?.endDate ?? date);
  const [timed, setTimed] = useState(Boolean(event?.startTime));
  const [startTime, setStartTime] = useState(event?.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(event?.endTime ?? "");
  const [color, setColor] = useState(event?.color ?? null);
  const [notes, setNotes] = useState(event?.notes ?? "");

  // YYYY-MM-DD and HH:MM compare like the days and times they hold.
  const endBeforeStart =
    endDate < startDate || (timed && endDate === startDate && endTime !== "" && endTime < startTime);
  const valid =
    title.trim() !== "" && startDate !== "" && endDate !== "" && (!timed || startTime !== "") && !endBeforeStart;

  /** Moving the start moves the end too, so the event keeps its length. */
  const changeStartDate = (next: string) => {
    if (next && startDate && endDate) setEndDate(addDays(endDate, daysBetween(startDate, next)));
    setStartDate(next);
  };

  const handleSubmit = (formEvent: FormEvent) => {
    formEvent.preventDefault();
    if (!valid) return;
    onSubmit({
      title: title.trim(),
      startDate,
      endDate,
      startTime: timed ? startTime : null,
      endTime: timed && endTime ? endTime : null,
      notes,
      color,
    });
  };

  return (
    <Dialog
      title={creating ? t("newEvent") : t("editEvent")}
      icon={creating ? <CalendarIcon /> : <PencilIcon />}
      className="event-dialog"
      onClose={onCancel}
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
                onChange={(e) => setStartTime(e.target.value)}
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

        <div className="dialog-footer dialog-footer-inline">
          {onDelete && (
            <button type="button" className="button event-delete" onClick={onDelete}>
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
      </form>
    </Dialog>
  );
}
