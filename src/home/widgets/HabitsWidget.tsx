import { useState } from "react";

import { addDays, formatDayTitle } from "../../calendar/calendarDates";
import { format, t } from "../../i18n";
import { CloseIcon } from "../../sidebar/icons";
import { HABIT_DAYS_KEPT, newWidgetId, type Habit } from "../layout";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { streakUpTo } from "./activity";
import { weekdayInitial } from "./MoodWidget";
import { WidgetEmpty, WidgetHeader, useToday } from "./shared";

/** Habits to keep up, with a tick for each of the last seven days and the streak. */
export function HabitsWidget({ widget, editing, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const today = useToday();
  const habits = widget.habits ?? [];
  const [draft, setDraft] = useState("");
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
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
            <span key={day} className={`habit-weekday d${i}${day === today ? " today" : ""}`} aria-hidden="true">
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
                      className={`habit-day d${i}${done ? " done" : ""}${day === today ? " today" : ""}`}
                      aria-pressed={done}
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
