import { t } from "../../i18n";
import { PAGE_TEMPLATES } from "../../templates/pageTemplates";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader } from "./shared";

/** Pages to start from, as on the old start screen. */
export function TemplatesWidget({ widget, context }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      <ul className="widget-list widget-template-list">
        {PAGE_TEMPLATES.map((template) => (
          <li key={template.id}>
            <button type="button" className="widget-row widget-template" onClick={() => context.onUseTemplate(template)}>
              <span className="widget-template-icon" aria-hidden="true">
                {template.icon}
              </span>
              <span className="widget-template-text">
                <span className="widget-row-title">{t(template.label)}</span>
                <span className="widget-row-meta">{t(template.description)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
