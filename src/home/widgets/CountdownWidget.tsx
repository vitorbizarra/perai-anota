import { useState } from "react";

import { daysBetween, parseIsoDate } from "../../calendar/calendarDates";
import { format, locale, t } from "../../i18n";
import { CheckIcon, PencilIcon } from "../../sidebar/icons";
import { DateInput } from "../../ui/DateTimeInput";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader, useToday } from "./shared";

/** "25 de dezembro de 2026". */
function longDate(iso: string): string {
  return new Intl.DateTimeFormat(locale(), { dateStyle: "long" }).format(parseIsoDate(iso));
}

/** Days left until a chosen day. */
export function CountdownWidget({ widget, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const today = useToday();
  const [form, setForm] = useState<{ title: string; date: string } | null>(() =>
    widget.date ? null : { title: widget.title ?? "", date: "" },
  );

  if (form) {
    return (
      <>
        <WidgetHeader icon={info.icon} title={t(info.title)} />
        <form
          className="widget-countdown-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.date) return;
            onChange({ title: form.title.trim(), date: form.date });
            setForm(null);
          }}
        >
          <input
            className="widget-inline-input"
            value={form.title}
            placeholder={t("widgetCountdownTitlePlaceholder")}
            aria-label={t("widgetCountdownTitlePlaceholder")}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
          <div className="widget-countdown-row">
            <DateInput
              className="widget-inline-input"
              value={form.date}
              aria-label={t("widgetCountdownDate")}
              onChange={(date) => setForm({ ...form, date })}
            />
            <button type="submit" className="button primary" disabled={!form.date}>
              <CheckIcon />
              {t("save")}
            </button>
          </div>
        </form>
      </>
    );
  }

  const date = widget.date!;
  const days = daysBetween(today, date);
  const value = days === 0 ? t("widgetCountdownToday") : String(Math.abs(days));
  const unit =
    days === 0
      ? ""
      : days > 0
        ? t(days === 1 ? "widgetCountdownDayLeft" : "widgetCountdownDaysLeft")
        : t(days === -1 ? "widgetCountdownDayAgo" : "widgetCountdownDaysAgo");
  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={widget.title || t(info.title)}
        actions={
          <button
            type="button"
            className="widget-header-button"
            onClick={() => setForm({ title: widget.title ?? "", date })}
            title={t("widgetCountdownEdit")}
            aria-label={t("widgetCountdownEdit")}
          >
            <PencilIcon />
          </button>
        }
      />
      <div className="widget-countdown" title={format("widgetCountdownOn", { date: longDate(date) })}>
        <span className="widget-big-number">{value}</span>
        {unit && <span className="widget-countdown-unit">{unit}</span>}
      </div>
      <p className="widget-empty settings-description">{longDate(date)}</p>
    </>
  );
}
