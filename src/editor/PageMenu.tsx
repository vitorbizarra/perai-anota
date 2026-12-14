import { useEffect, useRef, useState, type ReactNode } from "react";

import { t, type MessageKey } from "../i18n";
import { DotsIcon } from "../sidebar/icons";

export interface PageMenuItem {
  label: MessageKey;
  icon?: ReactNode;
  /** Heading of the group this item starts; items after it belong to it too. */
  section?: MessageKey;
  /** Destructive action: shown in red, after a separator. */
  danger?: boolean;
  onSelect: () => void;
  disabled?: boolean;
  /** An option that is on or off: shown with a switch. */
  checked?: boolean;
  /** Its keyboard shortcut, shown at the right. */
  shortcut?: string;
}

interface PageMenuProps {
  items: PageMenuItem[];
  /** Lines shown at the bottom of the menu (when the page was edited...), loaded on open. */
  loadInfo?: () => Promise<string[]>;
}

/** The "⋯" menu with actions for the open page. */
export function PageMenu({ items, loadInfo }: PageMenuProps) {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !loadInfo) return;
    let cancelled = false;
    loadInfo()
      .then((lines) => {
        if (!cancelled) setInfo(lines);
      })
      .catch((error: unknown) => console.error("Failed to load page info", error));
    return () => {
      cancelled = true;
    };
  }, [open, loadInfo]);

  return (
    <div className="page-menu" ref={rootRef}>
      <button
        type="button"
        className={open ? "toolbar-button active" : "toolbar-button"}
        aria-label={t("pageActions")}
        title={t("pageActions")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <DotsIcon />
      </button>
      {open && (
        <ul className="menu page-actions-menu" role="menu">
          {items.map((item) => (
            <li key={item.label} role="none">
              {item.danger && <div role="separator" className="menu-separator" />}
              {item.section && (
                <div className="menu-label" role="presentation">
                  {t(item.section)}
                </div>
              )}
              <button
                type="button"
                role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                aria-checked={item.checked}
                className={item.danger ? "menu-item-danger" : undefined}
                disabled={item.disabled}
                onClick={() => {
                  // A switch stays open, so its new state can be seen.
                  if (item.checked === undefined) setOpen(false);
                  item.onSelect();
                }}
              >
                {item.icon}
                <span className="menu-item-text">{t(item.label)}</span>
                {item.shortcut && <span className="menu-item-shortcut">{item.shortcut}</span>}
                {item.checked !== undefined && (
                  <span className={item.checked ? "menu-switch on" : "menu-switch"} aria-hidden="true" />
                )}
              </button>
            </li>
          ))}
          {info.length > 0 && (
            <li role="none" className="page-actions-info">
              {info.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
