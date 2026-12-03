import { useState } from "react";

import { addDays, formatDayTitle } from "../../calendar/calendarDates";
import { format, t } from "../../i18n";
import { CloseIcon } from "../../sidebar/icons";
import { HABIT_DAYS_KEPT, newWidgetId, type Habit } from "../layout";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { useWeekStart } from "../../calendar/weekStartPreference";
import { calendarWeeks, streakUpTo } from "./activity";
import { weekdayInitial } from "./MoodWidget";
import { WidgetEmpty, WidgetHeader, useToday } from "./shared";

/** Habits to keep up, with a tick for each day of this week and the streak. */
export function HabitsWidget({ widget, editing, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  useWeekStart();
  const today = useToday();
  const habits = widget.habits ?? [];
  const [draft, setDraft] = useState("");
  // This week, as the calendar has it: days to come show, but cannot be ticked yet.
  const days = calendarWeeks(today);
  // A narrow widget shows five days, or three, always with today among them.
  const now = days.indexOf(today);
  const five = Math.min(Math.max(now - 2, 0), 2);
  const three = Math.min(Math.max(now - 1, five), five + 2);
  const hide = (i: number) =>
    (i < five || i >= five + 5 ? " outside5" : "") + (i < three || i >= three + 3 ? " outside3" : "");
  const doneToday = habits.filter((habit) => habit.days.includes(today)).length;

  const save = (next: Habit[]) => {
    const oldest = addDays(today, -HABIT_DAYS_KEPT);
    onChange({ habits: next.map((habit) => ({ ...habit, days: habit.days.filter((day) => day >= oldest) })) });
  };
  const toggle = (habit: Habit, day: string) =>
    save(
      habits.map((h) =>
        h.id === habit.id ? { ...h, days: h.days.includes(day) ? h.days.filter((d) => d !== day) : [...h.days, day] } : h,
      ),
    );
  const add = () => {
    const name = draft.trim();
    if (!name) return;
    save([...habits, { id: newWidgetId(), name, days: [] }]);
    setDraft("");
  };

  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          habits.length > 0 && (
            <span className="widget-count" title={t("widgetHabitsToday")}>
              {doneToday}/{habits.length}
            </span>
          )
        }
      />
      {habits.length > 0 ? (
        <div className="habits-grid widget-scroll">
          <span />
          {days.map((day, i) => (
            <span key={day} className={`habit-weekday${hide(i)}${day === today ? " today" : ""}`} aria-hidden="true">
              {weekdayInitial(day)}
            </span>
          ))}
          <span />
          {habits.map((habit) => {
            const streak = streakUpTo(today, (day) => habit.days.includes(day));
            return (
              <div key={habit.id} className="habit-row">
                <span className="habit-name" title={habit.name}>
                  <span>{habit.name}</span>
                  <button
                    type="button"
                    className="widget-checklist-remove"
                    onClick={() => save(habits.filter((h) => h.id !== habit.id))}
                    aria-label={format("widgetHabitsRemove", { habit: habit.name })}
                    title={t("delete")}
                  >
                    <CloseIcon />
                  </button>
                </span>
                {days.map((day, i) => {
                  const done = habit.days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`habit-day${hide(i)}${done ? " done" : ""}${day === today ? " today" : ""}`}
                      aria-pressed={done}
                      disabled={day > today}
                      onClick={() => toggle(habit, day)}
                      title={`${habit.name}, ${formatDayTitle(day)}`}
                      aria-label={`${habit.name}, ${formatDayTitle(day)}`}
                    />
                  );
                })}
                <span
                  className={`habit-streak${streak > 0 ? " on" : ""}`}
                  title={format("widgetActivityStreak", { count: String(streak) })}
                >
                  {streak > 0 ? `🔥${streak}` : "·"}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <WidgetEmpty>{t("widgetHabitsEmpty")}</WidgetEmpty>
      )}
      <input
        className="widget-inline-input"
        value={draft}
        placeholder={t("widgetHabitsAdd")}
        aria-label={t("widgetHabitsAdd")}
        tabIndex={editing ? -1 : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") add();
        }}
      />
    </>
  );
}
