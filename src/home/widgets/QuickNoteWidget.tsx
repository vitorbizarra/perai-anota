import { t } from "../../i18n";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader } from "./shared";

/** A short text saved as it is typed, without opening a page. */
export function QuickNoteWidget({ widget, editing, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      <textarea
        className="widget-note"
        value={widget.text ?? ""}
        placeholder={t("widgetQuickNotePlaceholder")}
        aria-label={t(info.title)}
        readOnly={editing}
        tabIndex={editing ? -1 : undefined}
        spellCheck
        onChange={(event) => onChange({ text: event.target.value })}
      />
    </>
  );
}
