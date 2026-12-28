import { useEffect } from "react";

import type { Recurrence } from "../api/events";
import { format, getLanguage, locale, t, type MessageKey } from "../i18n";
import { DateInput } from "../ui/DateTimeInput";
import { parseIsoDate, weekStartsOn } from "./calendarDates";

type Frequency = Recurrence["frequency"];

const FREQUENCIES: { value: Frequency | null; label: MessageKey }[] = [
  { value: null, label: "repeatNone" },
  { value: "daily", label: "repeatDaily" },
  { value: "weekly", label: "repeatWeekly" },
  { value: "monthly", label: "repeatMonthly" },
  { value: "yearly", label: "repeatYearly" },
];

const UNITS: Record<Frequency, [one: MessageKey, many: MessageKey]> = {
  daily: ["repeatUnitDay", "repeatUnitDays"],
  weekly: ["repeatUnitWeek", "repeatUnitWeeks"],
  monthly: ["repeatUnitMonth", "repeatUnitMonths"],
  yearly: ["repeatUnitYear", "repeatUnitYears"],
};

type Ending = "never" | "until" | "count";

/** A new rule of a frequency, for an event starting on `startDate`. */
export function newRecurrence(frequency: Frequency, startDate: string): Recurrence {
  return {
    frequency,
    interval: 1,
    weekdays: frequency === "weekly" ? [parseIsoDate(startDate).getDay()] : [],
    until: null,
    count: null,
    position: null,
  };
}

/**
 * The weeks of the month a start date's weekday can repeat on: its week (1
 * to 4; none for a 5th one) and, in the month's last 7 days, the last.
 */
function positionsOf(startDate: string): { nth: number | null; last: boolean } {
  const start = parseIsoDate(startDate);
  const day = start.getDate();
  const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const week = Math.ceil(day / 7);
  return { nth: week <= 4 ? week : null, last: day + 7 > daysInMonth };
}

/**
 * "Na segunda terça-feira", "On the last Friday of November": the start
 * date's weekday in a week of the month, with the month for a yearly rule.
 */
function weekdayPositionLabel(position: number, startDate: string, withMonth: boolean): string {
  const start = parseIsoDate(startDate);
  const weekday = new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(start);
  const month = new Intl.DateTimeFormat(locale(), { month: "long" }).format(start);
  if (getLanguage() === "pt-BR") {
    // Sábado and domingo are masculine; the other weekdays are feminine.
    const masculine = start.getDay() === 0 || start.getDay() === 6;
    const ordinals = masculine
      ? ["primeiro", "segundo", "terceiro", "quarto"]
      : ["primeira", "segunda", "terceira", "quarta"];
    const which = position < 0 ? (masculine ? "último" : "última") : ordinals[position - 1];
    return `${masculine ? "No" : "Na"} ${which} ${weekday}${withMonth ? ` de ${month}` : ""}`;
  }
  const which = position < 0 ? "last" : ["first", "second", "third", "fourth"][position - 1];
  return `On the ${which} ${weekday}${withMonth ? ` of ${month}` : ""}`;
}

/** "Toda semana", "A cada 2 meses": how often, for the agenda. */
export function recurrenceSummary(rule: Recurrence): string {
  if (rule.interval === 1) return t(SUMMARIES[rule.frequency]);
  return format("repeatSummaryEvery", { count: String(rule.interval), unit: t(UNITS[rule.frequency][1]) });
}

const SUMMARIES: Record<Frequency, MessageKey> = {
  daily: "repeatSummaryDaily",
  weekly: "repeatSummaryWeekly",
  monthly: "repeatSummaryMonthly",
  yearly: "repeatSummaryYearly",
};

/** Why a rule cannot be saved, if it cannot. */
export function recurrenceError(rule: Recurrence | null, startDate: string): string | null {
  if (!rule) return null;
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 999) return t("repeatInvalidInterval");
  if (rule.count !== null && (!Number.isInteger(rule.count) || rule.count < 1 || rule.count > 9999)) {
    return t("repeatInvalidCount");
  }
  if (rule.frequency === "weekly" && rule.weekdays.length === 0) return t("repeatNoWeekdays");
  if (rule.until !== null && (rule.until === "" || rule.until < startDate)) return t("repeatUntilBeforeStart");
  return null;
}

/**
 * How an event repeats: not at all, or every N days, weeks (on chosen days),
 * months or years, ending never, on a day or after a number of times.
 */
export function RecurrenceField(props: {
  value: Recurrence | null;
  startDate: string;
  onChange: (rule: Recurrence | null) => void;
}) {
  const { value: rule, startDate, onChange } = props;
  const error = recurrenceError(rule, startDate);
  const ending: Ending = rule?.until !== null && rule?.until !== undefined ? "until" : rule?.count != null ? "count" : "never";
  const update = (changes: Partial<Recurrence>) => rule && onChange({ ...rule, ...changes });
  const start = startDate ? parseIsoDate(startDate) : new Date();
  const positions = startDate ? positionsOf(startDate) : { nth: null, last: false };

  // A new start date may not have the chosen week: take the one it has.
  const position = rule?.position ?? null;
  const positionFits = position === null || position === positions.nth || (position === -1 && positions.last);
  useEffect(() => {
    if (rule && !positionFits) onChange({ ...rule, position: positions.nth ?? -1 });
  }, [rule, positionFits, positions.nth, onChange]);

  return (
    <div className="field recurrence-field">
      <span className="field-label" id="event-repeat-label">
        {t("eventRepeatLabel")}
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby="event-repeat-label">
        {FREQUENCIES.map((option) => {
          const selected = (rule?.frequency ?? null) === option.value;
          return (
            <button
              key={option.value ?? "none"}
              type="button"
              role="radio"
              aria-checked={selected}
              className={selected ? "selected" : undefined}
              onClick={() => {
                if (selected) return;
                onChange(option.value ? { ...newRecurrence(option.value, startDate), until: rule?.until ?? null, count: rule?.count ?? null } : null);
              }}
            >
              {t(option.label)}
            </button>
          );
        })}
      </div>

      {rule && (
        <div className="recurrence-details">
          <label className="recurrence-row">
            <span className="recurrence-row-label">{t("repeatEvery")}</span>
            <input
              className="input recurrence-number"
              type="number"
              min={1}
              max={999}
              value={Number.isNaN(rule.interval) ? "" : rule.interval}
              onChange={(e) => update({ interval: e.target.valueAsNumber })}
            />
            <span>{t(UNITS[rule.frequency][rule.interval === 1 ? 0 : 1])}</span>
          </label>

          {rule.frequency === "weekly" && (
            <div className="recurrence-row">
              <span className="recurrence-row-label" id="event-weekdays-label">
                {t("repeatOnDays")}
              </span>
              <div className="recurrence-weekdays" role="group" aria-labelledby="event-weekdays-label">
                {weekdayOrder().map(({ day, short, long }) => {
                  const on = rule.weekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      aria-label={long}
                      title={long}
                      className={on ? "selected" : undefined}
                      onClick={() =>
                        update({
                          weekdays: on
                            ? rule.weekdays.filter((d) => d !== day)
                            : [...rule.weekdays, day].sort((a, b) => a - b),
                        })
                      }
                    >
                      {short}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(rule.frequency === "monthly" || rule.frequency === "yearly") && startDate && (
            <div className="recurrence-row">
              <span className="recurrence-row-label" id="event-on-label">
                {t("repeatOn")}
              </span>
              <div className="segmented recurrence-on" role="radiogroup" aria-labelledby="event-on-label">
                {[null, positions.nth, positions.last ? -1 : null]
                  .filter((option, index) => index === 0 || option !== null)
                  .map((option) => {
                    const yearly = rule.frequency === "yearly";
                    const label =
                      option === null
                        ? yearly
                          ? format("repeatOnDate", {
                              date: new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long" }).format(start),
                            })
                          : format("repeatOnDay", { day: String(start.getDate()) })
                        : weekdayPositionLabel(option, startDate, yearly);
                    const selected = rule.position === option;
                    return (
                      <button
                        key={String(option)}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={selected ? "selected" : undefined}
                        onClick={() => update({ position: option })}
                      >
                        {label}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
          {rule.frequency === "monthly" && rule.position === null && start.getDate() > 28 && (
            <span className="settings-description">{t("repeatMonthlySkips")}</span>
          )}

          <div className="recurrence-row">
            <span className="recurrence-row-label" id="event-ends-label">
              {t("repeatEndsLabel")}
            </span>
            <div className="segmented" role="radiogroup" aria-labelledby="event-ends-label">
              {(["never", "until", "count"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={ending === option}
                  className={ending === option ? "selected" : undefined}
                  onClick={() =>
                    update({
                      until: option === "until" ? (rule.until ?? startDate) : null,
                      count: option === "count" ? (rule.count ?? 10) : null,
                    })
                  }
                >
                  {t(option === "never" ? "repeatEndsNever" : option === "until" ? "repeatEndsOn" : "repeatEndsAfter")}
                </button>
              ))}
            </div>
            {ending === "until" && (
              <DateInput
                className="input recurrence-until"
                required
                min={startDate}
                aria-label={t("repeatEndsOn")}
                aria-invalid={(rule.until ?? "") < startDate || undefined}
                value={rule.until ?? ""}
                onChange={(until) => update({ until })}
              />
            )}
            {ending === "count" && (
              <label className="recurrence-count">
                <input
                  className="input recurrence-number"
                  type="number"
                  min={1}
                  max={9999}
                  value={rule.count === null || Number.isNaN(rule.count) ? "" : rule.count}
                  onChange={(e) => update({ count: e.target.valueAsNumber })}
                />
                <span>{t("repeatTimes")}</span>
              </label>
            )}
          </div>

          {error && (
            <span className="event-form-error" role="alert">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** The days of the week in the calendar's order, as 0 Sunday … 6 Saturday. */
function weekdayOrder(): { day: number; short: string; long: string }[] {
  const first = weekStartsOn();
  const short = new Intl.DateTimeFormat(locale(), { weekday: "narrow" });
  const long = new Intl.DateTimeFormat(locale(), { weekday: "long" });
  return Array.from({ length: 7 }, (_, i) => {
    const day = (first + i) % 7;
    // 2023-01-01 was a Sunday.
    const date = new Date(2023, 0, 1 + day);
    return { day, short: short.format(date), long: long.format(date) };
  });
}
