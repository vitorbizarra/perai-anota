import { useEffect, type ReactNode } from "react";

import { t } from "../i18n";
import { CloseIcon } from "../sidebar/icons";
import { popoverOpen } from "./Popover";

interface DialogProps {
  title: string;
  description?: ReactNode;
  /** Icon shown in a tile next to the title. */
  icon?: ReactNode;
  tone?: "default" | "danger";
  children?: ReactNode;
  /** Buttons, right-aligned at the bottom. */
  footer?: ReactNode;
  /** Extra class on the dialog, e.g. for a wider one. */
  className?: string;
  onClose: () => void;
}

/** A centered modal in the style of the settings dialog. Escape closes it. */
export function Dialog({
  title,
  description,
  icon,
  tone = "default",
  children,
  footer,
  className,
  onClose,
}: DialogProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !popoverOpen()) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop centered scrollable"
      onMouseDown={(event) => {
        // A dialog taller than the window scrolls: its scrollbar is not outside.
        if (event.clientX < event.currentTarget.clientWidth) onClose();
      }}
    >
      <div
        className={`dialog dialog-${tone}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog-header">
          {icon && <span className="icon-tile">{icon}</span>}
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t("dismiss")}
            title={t("dismiss")}
          >
            <CloseIcon />
          </button>
        </header>
        {(description || children) && (
          <div className="dialog-body">
            {description && <p className="settings-description">{description}</p>}
            {children}
          </div>
        )}
        {footer && <footer className="dialog-footer">{footer}</footer>}
      </div>
    </div>
  );
}
