import { addDays, formatDayTitle, formatWeekdayShort } from "../../calendar/calendarDates";
import { useWeekStart } from "../../calendar/weekStartPreference";
import { calendarWeeks } from "./activity";
import { t, type MessageKey } from "../../i18n";
import { MOOD_DAYS_KEPT, type MoodLevel } from "../layout";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader, useToday } from "./shared";

export const MOODS: { level: MoodLevel; emoji: string; label: MessageKey }[] = [
  { level: 1, emoji: "😣", label: "widgetMood1" },
  { level: 2, emoji: "😕", label: "widgetMood2" },
  { level: 3, emoji: "😐", label: "widgetMood3" },
  { level: 4, emoji: "🙂", label: "widgetMood4" },
  { level: 5, emoji: "😄", label: "widgetMood5" },
];

/** The first letter of a weekday, as the calendar's column headers. */
export function weekdayInitial(day: string): string {
  return formatWeekdayShort(day).charAt(0).toUpperCase();
}

/** How you feel today, with the days before as colored dots. */
export function MoodWidget({ widget, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  useWeekStart();
  const today = useToday();
  const moods = widget.moods ?? {};
  const current = moods[today];
  // This week in one row; taller, four weeks. Weeks start as in the calendar.
  const count = widget.h >= 2 ? 28 : 7;
  const days = calendarWeeks(today, count / 7);
  const week = Array.from({ length: 7 }, (_, i) => moods[addDays(today, -i)] ?? 0).filter((level) => level > 0);
  const average = week.length > 0 ? Math.round(week.reduce((sum, level) => sum + level, 0) / week.length) : null;

  const choose = (level: MoodLevel) => {
    const oldest = addDays(today, -MOOD_DAYS_KEPT);
    const next = Object.fromEntries(Object.entries(moods).filter(([day]) => day >= oldest && day !== today));
    // Choosing the same face again takes it back.
    if (current !== level) next[today] = level;
    onChange({ moods: next });
  };

  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          average && (
            <span className="widget-count" title={t("widgetMoodAverage")}>
              {MOODS[average - 1].emoji}
            </span>
          )
        }
      />
      <div className="mood-widget">
        <div className="mood-faces" role="radiogroup" aria-label={t("widgetMoodQuestion")}>
          {MOODS.map((mood) => (
            <button
              key={mood.level}
              type="button"
              role="radio"
              aria-checked={current === mood.level}
              className={`mood-face${current === mood.level ? " chosen" : ""}${current && current !== mood.level ? " dimmed" : ""}`}
              onClick={() => choose(mood.level)}
              title={t(mood.label)}
              aria-label={t(mood.label)}
            >
              {mood.emoji}
            </button>
          ))}
        </div>
        <div className={`mood-history${count > 7 ? " month" : ""}`}>
          {days.slice(0, 7).map((day) => (
            <span key={`h-${day}`} className="mood-weekday" aria-hidden="true">
              {weekdayInitial(day)}
            </span>
          ))}
          {days.map((day) => {
            const level = moods[day];
            return (
              <span
                key={day}
                className={`mood-dot${level ? ` level-${level}` : ""}${day === today ? " today" : ""}${day > today ? " future" : ""}`}
                title={`${formatDayTitle(day)}${level ? `: ${t(MOODS[level - 1].label)}` : ""}`}
              />
            );
          })}
        </div>
      </div>
    </>
  );
}
