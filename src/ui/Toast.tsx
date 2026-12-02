import { useEffect, type ReactNode } from "react";

import { t } from "../i18n";
import { AlertIcon, CheckIcon, CloseIcon } from "../sidebar/icons";

const INFO_TIMEOUT_MS = 6000;
/** Notices with an action (e.g. "Undo") stay a bit longer. */
const ACTION_TIMEOUT_MS = 10000;

export interface Notice {
  kind: "error" | "info";
  text: string;
  action?: { label: string; icon?: ReactNode; onAction: () => void };
  /** Replaces the check (or alert) icon. */
  icon?: ReactNode;
  /** Stays until closed, instead of closing by itself. */
  persistent?: boolean;
}

/** A floating notice in the bottom-right corner. Info notices close by themselves. */
export function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  useEffect(() => {
    if (notice.kind !== "info" || notice.persistent) return;
    const timer = setTimeout(onDismiss, notice.action ? ACTION_TIMEOUT_MS : INFO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [notice, onDismiss]);

  return (
    <div className="toast-region">
      <div
        className={`toast toast-${notice.kind}`}
        role={notice.kind === "error" ? "alert" : "status"}
      >
        <span className="icon-tile">{notice.icon ?? (notice.kind === "error" ? <AlertIcon /> : <CheckIcon />)}</span>
        <p className="toast-text">{notice.text}</p>
        {notice.action && (
          <button
            type="button"
            className="button"
            onClick={() => {
              notice.action?.onAction();
              onDismiss();
            }}
          >
            {notice.action.icon}
            {notice.action.label}
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          onClick={onDismiss}
          aria-label={t("dismiss")}
          title={t("dismiss")}
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}
