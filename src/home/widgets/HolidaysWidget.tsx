import { addDays, daysBetween, formatShortDay } from "../../calendar/calendarDates";
import { useDimOptionalHolidays, useHolidayRegions, useShownHolidays } from "../../calendar/holidayPreferences";
import { format, t } from "../../i18n";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetEmpty, WidgetHeader, useToday } from "./shared";

const SHOWN = 12;

/** "hoje", "amanhã", "em 12 dias". */
function inDays(days: number): string {
  if (days === 0) return t("widgetHolidaysToday");
  if (days === 1) return t("widgetHolidaysTomorrow");
  return format("widgetHolidaysInDays", { count: String(days) });
}

/** The next holidays of the places chosen in the calendar settings. */
export function HolidaysWidget({ widget, context }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const today = useToday();
  const regions = useHolidayRegions();
  const several = regions.length > 1;
  const dimOptional = useDimOptionalHolidays();
  const holidays = [...useShownHolidays(today, addDays(today, 366)).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, list]) => list)
    .slice(0, SHOWN);
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      {regions.length === 0 ? (
        <WidgetEmpty>{t("widgetHolidaysNoRegion")}</WidgetEmpty>
      ) : (
        <ul className="widget-list widget-holiday-list">
          {holidays.map((holiday) => {
            const notes = [several && t(`region_${holiday.region}`), holiday.optional && t("holidayOptional")].filter(Boolean);
            return (
              <li key={`${holiday.region}:${holiday.date}:${holiday.name}`}>
                <button
                  type="button"
                  className={dimOptional && holiday.optional ? "widget-row widget-holiday optional" : "widget-row widget-holiday"}
                  onClick={() => context.onOpenCalendar(holiday.date)}
                  title={notes.length ? `${holiday.name} (${notes.join(", ")})` : holiday.name}
                >
                  <span className="widget-holiday-date">{formatShortDay(holiday.date)}</span>
                  <span className="widget-row-title">{holiday.name}</span>
                  <span className="widget-row-meta">{inDays(daysBetween(today, holiday.date))}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
