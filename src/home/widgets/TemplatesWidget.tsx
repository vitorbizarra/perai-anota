import { t } from "../../i18n";
import { PlusIcon } from "../../sidebar/icons";
import { PAGE_TEMPLATES } from "../../templates/pageTemplates";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader } from "./shared";

/**
 * Pages to start from, as cards that fill the widget: three columns when it
 * is wide, two when it is medium, and a compact list when it is narrow.
 */
export function TemplatesWidget({ widget, context }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      <div className="template-tiles">
        {PAGE_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="template-tile"
            onClick={() => context.onUseTemplate(template)}
            title={`${t(template.label)}: ${t(template.description)}`}
          >
            <span className="template-tile-icon" aria-hidden="true">
              {template.icon}
            </span>
            <span className="template-tile-text">
              <span className="template-tile-name">{t(template.label)}</span>
              <span className="template-tile-description">{t(template.description)}</span>
            </span>
            <span className="template-tile-add" aria-hidden="true">
              <PlusIcon />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
