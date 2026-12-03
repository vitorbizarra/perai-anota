import { formatMonthName, weekStartsOn } from "../../calendar/calendarDates";
import { t } from "../../i18n";
import { useWeekStart } from "../../calendar/weekStartPreference";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader, useNow } from "./shared";

/** How much of the span from `start` to `end` has gone by at `now`, from 0 to 1. */
function share(now: Date, start: Date, end: Date): number {
  return Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime())));
}

/** How much of today, this week, this month and this year has gone by. */
export function TimeProgressWidget({ widget }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const now = useNow();
  useWeekStart();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = new Date(year, month, now.getDate());
  const weekStart = new Date(year, month, now.getDate() - ((now.getDay() - weekStartsOn() + 7) % 7));
  const rows = [
    { label: t("calendarToday"), value: share(now, day, new Date(year, month, now.getDate() + 1)) },
    {
      label: t("widgetProgressWeek"),
      value: share(now, weekStart, new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7)),
    },
    { label: formatMonthName(year, month), value: share(now, new Date(year, month, 1), new Date(year, month + 1, 1)) },
    { label: String(year), value: share(now, new Date(year, 0, 1), new Date(year + 1, 0, 1)) },
  ];
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      <ul className="widget-progress-list">
        {rows.map((row) => (
          <li key={row.label}>
            <span className="widget-progress-label">
              <span>{row.label}</span>
              <span className="widget-row-meta">{Math.floor(row.value * 100)}%</span>
            </span>
            <span className="widget-progress-track" aria-hidden="true">
              <span className="widget-progress-fill" style={{ width: `${row.value * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
