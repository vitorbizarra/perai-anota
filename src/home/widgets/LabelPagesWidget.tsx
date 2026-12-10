import { useMemo } from "react";

import { labelStyle } from "../../editor/PageLabels";
import { getLanguage, t } from "../../i18n";
import { TagIcon } from "../../sidebar/icons";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { PageRows, WidgetEmpty, WidgetHeader } from "./shared";

/** The pages carrying a chosen label, by title. */
export function LabelPagesWidget({ widget, context, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const label = context.labels.find((l) => l.id === widget.labelId);
  const collator = useMemo(() => new Intl.Collator(getLanguage(), { sensitivity: "base" }), []);

  if (!label) {
    return (
      <>
        <WidgetHeader icon={info.icon} title={t(info.title)} />
        {widget.labelId != null && <WidgetEmpty>{t("widgetLabelPagesMissing")}</WidgetEmpty>}
        {context.labels.length > 0 ? (
          <div className="widget-picker widget-interactive">
            <p className="widget-subtitle">{t("widgetLabelPagesPick")}</p>
            <ul className="widget-list">
              {context.labels.map((option) => {
                const count = context.pages.filter((p) => p.labels.includes(option.id)).length;
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      className="widget-row"
                      onClick={() => onChange({ labelId: option.id })}
                    >
                      <span className="label-dot" style={labelStyle(option.color)} />
                      <span className="widget-row-title">{option.name}</span>
                      <span className="widget-row-meta">{count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <WidgetEmpty>{t("widgetLabelPagesNoLabels")}</WidgetEmpty>
        )}
      </>
    );
  }

  const pages = context.pages
    .filter((page) => page.labels.includes(label.id))
    .sort((a, b) => collator.compare(a.title || t("untitledPage"), b.title || t("untitledPage")));
  return (
    <>
      <WidgetHeader
        icon={<span className="label-dot" style={labelStyle(label.color)} />}
        title={label.name}
        actions={
          <>
            <span className="widget-count">{pages.length}</span>
            <button
              type="button"
              className="widget-header-button"
              onClick={() => onChange({ labelId: null })}
              title={t("widgetLabelPagesChange")}
              aria-label={t("widgetLabelPagesChange")}
            >
              <TagIcon />
            </button>
          </>
        }
      />
      {pages.length > 0 ? (
        <PageRows items={pages.map((page) => ({ page }))} onOpen={context.onOpenPage} />
      ) : (
        <WidgetEmpty>{t("widgetLabelPagesEmpty")}</WidgetEmpty>
      )}
    </>
  );
}
