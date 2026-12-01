import { useEffect } from "react";

import { t } from "../i18n";
import { AlertIcon, CheckIcon, CloseIcon } from "../sidebar/icons";

const INFO_TIMEOUT_MS = 6000;

export interface Notice {
  kind: "error" | "info";
  text: string;
}

/** A floating notice in the bottom-right corner. Info notices close by themselves. */
export function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  useEffect(() => {
    if (notice.kind !== "info") return;
    const timer = setTimeout(onDismiss, INFO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [notice, onDismiss]);

  return (
    <div className="toast-region">
      <div
        className={`toast toast-${notice.kind}`}
        role={notice.kind === "error" ? "alert" : "status"}
      >
        <span className="icon-tile">{notice.kind === "error" ? <AlertIcon /> : <CheckIcon />}</span>
        <p className="toast-text">{notice.text}</p>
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
