import { useEffect, useMemo, useState } from "react";

import { addDays, formatDayTitle, parseIsoDate, weekStartsOn } from "../../calendar/calendarDates";
import { format, t } from "../../i18n";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { useActivity } from "./activity";
import { WidgetHeader, useToday } from "./shared";

const GAP = 3;

/** How big the squares are and how many weeks fit, from the room the map has. */
function useFit(element: HTMLElement | null): { cell: number; weeks: number } {
  const [fit, setFit] = useState({ cell: 10, weeks: 20 });
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const cell = Math.max(6, Math.min(22, Math.floor((height + GAP) / 7) - GAP));
      const weeks = Math.max(1, Math.floor((width + GAP) / (cell + GAP)));
      setFit((current) => (current.cell === cell && current.weeks === weeks ? current : { cell, weeks }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return fit;
}

/** A square per day, darker on days more was written, like a contributions map. */
export function ActivityWidget({ widget, context }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const activity = useActivity(context);
  const today = useToday();
  const [map, setMap] = useState<HTMLDivElement | null>(null);
  const { cell, weeks } = useFit(map);

  const { cells, total } = useMemo(() => {
    // The last column is this week: it starts on the week's first day.
    const offset = (parseIsoDate(today).getDay() - weekStartsOn() + 7) % 7;
    const first = addDays(today, -offset - (weeks - 1) * 7);
    const shown = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
    // Levels split the days written on into four, so a busy month does not wash out the rest.
    const edits = shown
      .map((day) => activity.days.get(day)?.edits ?? 0)
      .filter((count) => count > 0)
      .sort((a, b) => a - b);
    const quartile = (q: number) => edits[Math.min(edits.length - 1, Math.floor(edits.length * q))] ?? 0;
    const limits = [quartile(0.25), quartile(0.5), quartile(0.75)];
    let total = 0;
    const cells = shown.map((day) => {
      const found = activity.days.get(day);
      if (found) total += found.pages;
      const count = found?.edits ?? 0;
      const level = count === 0 ? 0 : 1 + limits.filter((limit) => count > limit).length;
      return { day, level, pages: found?.pages ?? 0, future: day > today };
    });
    return { cells, total };
  }, [activity.days, today, weeks]);

  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          activity.streak > 0 && (
            <span className="activity-streak" title={format("widgetActivityStreak", { count: String(activity.streak) })}>
              🔥 {activity.streak}
            </span>
          )
        }
      />
      <div
        className="activity-map"
        ref={setMap}
        style={{ gridTemplateRows: `repeat(7, ${cell}px)`, gridAutoColumns: `${cell}px`, gap: `${GAP}px` }}
        role="img"
        aria-label={format("widgetActivitySummary", { count: String(total) })}
      >
        {cells.map(({ day, level, pages, future }) => (
          <span
            key={day}
            className={`activity-cell level-${level}${future ? " future" : ""}${day === today ? " today" : ""}`}
            title={
              future
                ? undefined
                : `${formatDayTitle(day)}: ${
                    pages === 0
                      ? t("widgetActivityNone")
                      : format(pages === 1 ? "widgetActivityPage" : "widgetActivityPages", { count: String(pages) })
                  }`
            }
          />
        ))}
      </div>
    </>
  );
}
