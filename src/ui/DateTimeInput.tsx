import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import {
  addDays,
  formatDayTitle,
  formatEventTime,
  formatMonthTitle,
  monthGrid,
  parseIsoDate,
  todayIso,
  toIsoDate,
  weekdayNames,
} from "../calendar/calendarDates";
import { parseTypedDate, parseTypedTime } from "../calendar/dateInputParsing";
import { formatShortDate, useDateFormats } from "../dateFormats";
import { t } from "../i18n";
import { CalendarIcon, ChevronIcon, ChevronLeftIcon, ClockIcon } from "../sidebar/icons";
import { Popover } from "./Popover";

interface FieldProps {
  /** The stored value (YYYY-MM-DD or HH:MM), or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Clearing the text brings the last value back instead of leaving none. */
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
}

interface PickerFieldProps extends FieldProps {
  shown: string;
  placeholder: string;
  parse: (text: string) => string | null;
  /** Reads what is typed before it is finished, when no more typing would change it. */
  parseEarly?: (text: string) => string | null;
  icon: ReactNode;
  pickerLabel: string;
  picker: (pick: (value: string) => void) => ReactNode;
}

/**
 * A text field that reads what is typed when it is left (or on Enter), with a
 * button that opens a picker. Text that makes no sense goes back to the last
 * value.
 */
function PickerField(props: PickerFieldProps) {
  const { value, onChange, required, className, shown, placeholder, parse, parseEarly, icon, pickerLabel } = props;
  /** What is being typed; null shows the value. */
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => setOpen(false), []);

  /** Takes what was typed; false when it is not a value. */
  const commit = (): boolean => {
    if (draft === null) return true;
    const next = draft.trim() === "" && !required ? "" : parse(draft);
    if (next === null) return false;
    if (next !== value) onChange(next);
    setDraft(null);
    return true;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !commit()) {
      // Submitting now would save the last value, not the one on screen.
      event.preventDefault();
      setWrong(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      commit();
      setOpen(true);
    }
  };

  return (
    <span className="picker-field" ref={rootRef}>
      <input
        ref={inputRef}
        className={className ?? "input"}
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-label={props["aria-label"]}
        aria-labelledby={props["aria-labelledby"]}
        aria-required={required}
        aria-invalid={wrong || props["aria-invalid"] || undefined}
        value={draft ?? shown}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          setWrong(false);
          const early = parseEarly?.(text);
          if (early && early !== value) onChange(early);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          commit();
          setDraft(null);
          setWrong(false);
        }}
      />
      <button
        type="button"
        className="picker-field-button"
        aria-label={pickerLabel}
        title={pickerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {icon}
      </button>
      {open && (
        <Popover anchor={rootRef} label={pickerLabel} onClose={close}>
          {props.picker((next) => {
            setDraft(null);
            if (next !== value) onChange(next);
            close();
            inputRef.current?.focus();
          })}
        </Popover>
      )}
    </span>
  );
}

/** A date, written and read as the UI language does, with a month to pick it from. */
export function DateInput({ min, ...props }: FieldProps & { /** The first day the month offers. */ min?: string }) {
  return (
    <PickerField
      {...props}
      shown={props.value ? formatShortDate(parseIsoDate(props.value)) : ""}
      placeholder={t("datePlaceholder")}
      parse={parseTypedDate}
      parseEarly={(text) => parseTypedDate(text, true)}
      icon={<CalendarIcon />}
      pickerLabel={t("chooseDate")}
      picker={(pick) => <DayPicker value={props.value} min={min} onPick={pick} />}
    />
  );
}

/** A time, in the app's 24 or 12 hours, with every half hour to pick from. */
export function TimeInput(props: FieldProps) {
  useDateFormats();
  return (
    <PickerField
      {...props}
      shown={props.value ? formatEventTime(props.value) : ""}
      placeholder={formatEventTime("09:00")}
      parse={parseTypedTime}
      icon={<ClockIcon />}
      pickerLabel={t("chooseTime")}
      picker={(pick) => <TimePicker value={props.value} onPick={pick} />}
    />
  );
}

/** A month of days. Arrows move by day and week, Page Up and Down by month. */
function DayPicker({ value, min, onPick }: { value: string; min?: string; onPick: (day: string) => void }) {
  const today = todayIso();
  const [focused, setFocused] = useState(() => {
    const day = value || today;
    return min && day < min ? min : day;
  });
  const gridRef = useRef<HTMLDivElement>(null);
  const shownMonth = parseIsoDate(focused);
  const [year, month] = [shownMonth.getFullYear(), shownMonth.getMonth()];
  /** Set when the keyboard moved, so the arrows of the header keep their focus. */
  const moveFocus = useRef(true);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${focused}"]`)?.focus();
  }, [focused]);

  const go = (day: string) => setFocused(min && day < min ? min : day);

  /** The same day another month, or the last one of a shorter month. */
  const shiftMonth = (count: number) => {
    const last = new Date(year, month + count + 1, 0).getDate();
    go(toIsoDate(new Date(year, month + count, Math.min(shownMonth.getDate(), last))));
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const months = { PageUp: -1, PageDown: 1 }[event.key];
    if (days === undefined && months === undefined) return;
    event.preventDefault();
    moveFocus.current = true;
    if (days !== undefined) go(addDays(focused, days));
    else shiftMonth(months!);
  };

  return (
    <div className="day-picker">
      <header className="day-picker-header">
        <span className="day-picker-title" aria-live="polite">
          {formatMonthTitle(year, month)}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label={t("calendarPreviousMonth")}
          title={t("calendarPreviousMonth")}
          onClick={() => shiftMonth(-1)}
        >
          <ChevronLeftIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t("calendarNextMonth")}
          title={t("calendarNextMonth")}
          onClick={() => shiftMonth(1)}
        >
          <ChevronIcon expanded={false} />
        </button>
      </header>
      <div className="day-picker-grid" ref={gridRef} onKeyDown={handleKeyDown}>
        {weekdayNames().map((name) => (
          <span key={name} className="day-picker-weekday" title={name} aria-hidden="true">
            {name.charAt(0).toUpperCase()}
          </span>
        ))}
        {monthGrid(year, month).map((date) => {
          const day = toIsoDate(date);
          const classes = ["day-picker-day"];
          if (date.getMonth() !== month) classes.push("outside");
          if (day === today) classes.push("today");
          if (day === value) classes.push("selected");
          return (
            <button
              key={day}
              type="button"
              className={classes.join(" ")}
              data-day={day}
              tabIndex={day === focused ? 0 : -1}
              disabled={min !== undefined && day < min}
              aria-label={`${formatDayTitle(day)}, ${date.getFullYear()}`}
              aria-current={day === today ? "date" : undefined}
              aria-pressed={day === value}
              onClick={() => onPick(day)}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const HALF_HOURS = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

function TimePicker({ value, onPick }: { value: string; onPick: (time: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  /** The chosen time, or the half hour before it. */
  const start = value ? HALF_HOURS.filter((time) => time <= value).length - 1 : HALF_HOURS.indexOf("09:00");

  useEffect(() => {
    const list = ref.current;
    const option = list?.children[start] as HTMLElement | undefined;
    if (!list || !option) return;
    list.scrollTop = option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
    option.focus({ preventScroll: true });
  }, [start]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const options = [...event.currentTarget.children] as HTMLElement[];
    options[options.indexOf(document.activeElement as HTMLElement) + step]?.focus();
  };

  return (
    <div className="time-picker" ref={ref} onKeyDown={handleKeyDown}>
      {HALF_HOURS.map((time, index) => (
        <button
          key={time}
          type="button"
          className={time === value ? "selected" : undefined}
          tabIndex={index === start ? 0 : -1}
          aria-pressed={time === value}
          onClick={() => onPick(time)}
        >
          {formatEventTime(time)}
        </button>
      ))}
    </div>
  );
}
