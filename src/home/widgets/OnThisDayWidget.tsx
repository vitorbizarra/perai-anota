import { useEffect, useState } from "react";

import { listOnThisDay, type PastWriting } from "../../api/home";
import { addDays } from "../../calendar/calendarDates";
import { format, t } from "../../i18n";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { PageRows, WidgetEmpty, WidgetHeader, useToday } from "./shared";

/** "A week ago", "3 months ago", "1 year ago": how long before today `day` was. */
function howLongAgo(day: string, today: string): string {
  if (day === addDays(today, -7)) return t("widgetOnThisDayWeek");
  const months =
    (Number(today.slice(0, 4)) - Number(day.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(day.slice(5, 7));
  if (months % 12 === 0) {
    const years = months / 12;
    return format(years === 1 ? "widgetOnThisDayYear" : "widgetOnThisDayYears", { count: String(years) });
  }
  return format(months === 1 ? "widgetOnThisDayMonth" : "widgetOnThisDayMonths", { count: String(months) });
}

/** Pages written on a day like today: a week, months or years before. */
export function OnThisDayWidget({ widget, context }: WidgetProps) {
  const { workspaceId, revision, onError } = context;
  const info = WIDGET_INFO[widget.kind];
  const today = useToday();
  const [found, setFound] = useState<PastWriting[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listOnThisDay(workspaceId, today)
      .then((list) => {
        if (!cancelled) setFound(list);
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [workspaceId, revision, today, onError]);

  // One group per day, most recent first; a page shows once, on its most recent day.
  const pages = new Map(context.pages.map((page) => [page.id, page]));
  const seen = new Set<number>();
  const groups: { day: string; items: { page: (typeof context.pages)[number]; meta?: string }[] }[] = [];
  for (const writing of found ?? []) {
    const page = pages.get(writing.pageId);
    if (!page || seen.has(page.id)) continue;
    seen.add(page.id);
    const meta = writing.created ? t("widgetOnThisDayCreated") : t("widgetOnThisDayEdited");
    const group = groups.find((g) => g.day === writing.day);
    if (group) group.items.push({ page, meta });
    else groups.push({ day: writing.day, items: [{ page, meta }] });
  }

  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      {found &&
        (groups.length > 0 ? (
          <div className="widget-scroll">
            {groups.map((group) => (
              <section key={group.day} className="on-this-day-group">
                <h3 className="widget-subtitle">{howLongAgo(group.day, today)}</h3>
                <PageRows items={group.items} labels={context.labels} onOpen={context.onOpenPage} />
              </section>
            ))}
          </div>
        ) : (
          <WidgetEmpty>{t("widgetOnThisDayEmpty")}</WidgetEmpty>
        ))}
    </>
  );
}
