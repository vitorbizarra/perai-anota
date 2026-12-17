import { format, t } from "../i18n";
import { ChoiceRow } from "../settings/ChoiceRow";
import { DownloadIcon, LockIcon, PlugIcon, RefreshIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";
import {
  runUpdateCheck,
  setUpdateCheckPreference,
  setUpdateDialogOpen,
  useUpdateCheckPreference,
  useUpdateStatus,
  type UpdateStatus,
} from "./updates";

function statusText(status: UpdateStatus): string {
  switch (status.kind) {
    case "checking":
      return t("updateChecking");
    case "upToDate":
      return t("updateUpToDate");
    case "available":
      return format("updateAvailable", { version: status.info.version });
    case "error":
      return t("updateCheckFailed");
    default:
      return t("updateCheckDescription");
  }
}

/** Settings › Updates: check now, and whether to check when the app opens. */
export function UpdateSettings() {
  const preference = useUpdateCheckPreference();
  const status = useUpdateStatus();
  const available = status.kind === "available";

  return (
    <>
      <section className="settings-group">
        <h3>{t("updatesTitle")}</h3>
        <p className="settings-description">{t("updatesDescription")}</p>
        <div className="setting-rows">
          <SettingRow
            icon={available ? <DownloadIcon /> : <RefreshIcon />}
            title={t("updateCheckTitle")}
            description={statusText(status)}
            action={
              available ? (
                <button type="button" className="button primary" onClick={() => setUpdateDialogOpen(true)}>
                  <DownloadIcon />
                  {t("updateSeeWhatsNew")}
                </button>
              ) : (
                <button
                  type="button"
                  className="button"
                  disabled={status.kind === "checking"}
                  onClick={() => void runUpdateCheck()}
                >
                  <RefreshIcon />
                  {t("updateCheckAction")}
                </button>
              )
            }
          />
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("updateAutoTitle")}</h3>
        <div className="setting-rows" role="radiogroup" aria-label={t("updateAutoTitle")}>
          <ChoiceRow
            selected={preference === "on"}
            tile={
              <span className="icon-tile">
                <PlugIcon />
              </span>
            }
            label={t("updateAutoOn")}
            description={t("updateAutoOnDescription")}
            onSelect={() => setUpdateCheckPreference("on")}
          />
          <ChoiceRow
            selected={preference !== "on"}
            tile={
              <span className="icon-tile">
                <LockIcon />
              </span>
            }
            label={t("updateAutoOff")}
            description={t("updateAutoOffDescription")}
            onSelect={() => setUpdateCheckPreference("off")}
          />
        </div>
      </section>
    </>
  );
}
