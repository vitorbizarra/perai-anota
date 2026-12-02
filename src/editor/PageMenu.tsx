import { useEffect, useRef, useState, type ReactNode } from "react";

import { t, type MessageKey } from "../i18n";
import { CheckIcon, DotsIcon } from "../sidebar/icons";

export interface PageMenuItem {
  label: MessageKey;
  icon?: ReactNode;
  /** Destructive action: shown in red, after a separator. */
  danger?: boolean;
  onSelect: () => void;
  disabled?: boolean;
  /** An option that is on or off: shown with a check while on. */
  checked?: boolean;
}

/** The "⋯" menu with actions for the open page. */
export function PageMenu({ items }: { items: PageMenuItem[] }) {
  const [open, setOpen] = useState(false);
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
        <ul className="menu" role="menu">
          {items.map((item) => (
            <li key={item.label} role="none">
              {item.danger && <div role="separator" className="menu-separator" />}
              <button
                type="button"
                role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                aria-checked={item.checked}
                className={item.danger ? "menu-item-danger" : undefined}
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.icon}
                <span className="menu-item-text">{t(item.label)}</span>
                {item.checked && (
                  <span className="menu-item-check">
                    <CheckIcon />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
