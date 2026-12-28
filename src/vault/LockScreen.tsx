import { t } from "../i18n";
import { LockIcon } from "../sidebar/icons";
import { ensureUnlocked } from "./vault";

/** Shown in place of a private page or workspace while locked. */
export function LockScreen({ kind }: { kind: "page" | "workspace" }) {
  return (
    <div className="empty-state lock-screen">
      <span className="icon-tile">
        <LockIcon />
      </span>
      <h2>{t(kind === "page" ? "vaultLockedPage" : "vaultLockedWorkspace")}</h2>
      <p className="settings-description">{t("vaultLockedHint")}</p>
      <button type="button" className="button primary" onClick={() => void ensureUnlocked()}>
        <LockIcon />
        {t("vaultUnlock")}
      </button>
    </div>
  );
}
