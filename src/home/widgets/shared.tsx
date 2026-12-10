import { useEffect, useState, type ReactNode } from "react";

import type { Label } from "../../api/labels";
import type { PageSummary } from "../../api/pages";
import { LabelDots } from "../../editor/PageLabels";
import { toIsoDate } from "../../calendar/calendarDates";
import { t } from "../../i18n";
import { PageGlyph } from "../../sidebar/PageGlyph";

/** A widget's title row: icon, name and, at the right, its own controls. */
export function WidgetHeader(props: { icon: ReactNode; title: ReactNode; actions?: ReactNode }) {
  return (
    <header className="widget-header">
      <span className="widget-header-icon">{props.icon}</span>
      <h2 className="widget-title">{props.title}</h2>
      {props.actions && <div className="widget-header-actions">{props.actions}</div>}
    </header>
  );
}

/** A short line saying there is nothing to show yet. */
export function WidgetEmpty({ children }: { children: ReactNode }) {
  return <p className="widget-empty settings-description">{children}</p>;
}

/** Pages as clickable rows, with the page's icon, its labels as dots and something at the right. */
export function PageRows(props: {
  items: readonly { page: PageSummary; meta?: string }[];
  /** The workspace's labels; the pages' own show as dots after the title. */
  labels?: readonly Label[];
  onOpen: (id: number) => void;
}) {
  const labelsById = new Map((props.labels ?? []).map((label) => [label.id, label]));
  return (
    <ul className="widget-list widget-page-list">
      {props.items.map(({ page, meta }) => (
        <li key={page.id}>
          <button type="button" className="widget-row" onClick={() => props.onOpen(page.id)}>
            <PageGlyph icon={page.icon} />
            <span className="widget-row-title">{page.title || t("untitledPage")}</span>
            <LabelDots labels={page.labels.flatMap((id) => labelsById.get(id) ?? [])} />
            {meta && <span className="widget-row-meta">{meta}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The current time, updated when the minute changes (or every `step` milliseconds, on the dot). */
export function useNow(step = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), step - (now.getTime() % step) + 20);
    return () => window.clearTimeout(timer);
  }, [now, step]);
  return now;
}

/** Today as YYYY-MM-DD, changing at midnight. */
export function useToday(): string {
  return toIsoDate(useNow());
}
