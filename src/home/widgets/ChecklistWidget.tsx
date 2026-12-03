import { useState } from "react";

import { format, t } from "../../i18n";
import { CloseIcon, TrashIcon } from "../../sidebar/icons";
import { newWidgetId } from "../layout";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader } from "./shared";

/** A to-do list of its own, without opening a page. */
export function ChecklistWidget({ widget, editing, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const items = widget.items ?? [];
  const [draft, setDraft] = useState("");
  const done = items.filter((item) => item.done).length;

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    onChange({ items: [...items, { id: newWidgetId(), text, done: false }] });
    setDraft("");
  };

  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          <>
            {items.length > 0 && (
              <span className="widget-count">
                {done}/{items.length}
              </span>
            )}
            {done > 0 && (
              <button
                type="button"
                className="widget-header-button"
                onClick={() => onChange({ items: items.filter((item) => !item.done) })}
                title={t("widgetChecklistClear")}
                aria-label={t("widgetChecklistClear")}
              >
                <TrashIcon />
              </button>
            )}
          </>
        }
      />
      <ul className="widget-checklist">
        {items.map((item) => (
          <li key={item.id} className={item.done ? "done" : undefined}>
            <label>
              <input
                type="checkbox"
                checked={item.done}
                onChange={() =>
                  onChange({ items: items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)) })
                }
              />
              <span>{item.text}</span>
            </label>
            <button
              type="button"
              className="widget-checklist-remove"
              onClick={() => onChange({ items: items.filter((i) => i.id !== item.id) })}
              aria-label={format("widgetChecklistRemove", { item: item.text })}
              title={t("delete")}
            >
              <CloseIcon />
            </button>
          </li>
        ))}
      </ul>
      <input
        className="widget-inline-input"
        value={draft}
        placeholder={t("widgetChecklistAdd")}
        aria-label={t("widgetChecklistAdd")}
        tabIndex={editing ? -1 : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") add();
        }}
      />
    </>
  );
}
