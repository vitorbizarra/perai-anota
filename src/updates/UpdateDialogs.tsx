import { useCallback, useEffect, useRef, useState } from "react";

import { installUpdate, type InstallProgress, type UpdateInfo } from "../api/updates";
import { formatTemplateDate } from "../dateFormats";
import { autosaver } from "../editor/autosave";
import { format, t, useLanguage } from "../i18n";
import { translateError } from "../i18n/errors";
import { DownloadIcon, RefreshIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { notesForLanguage, ReleaseNotes } from "./ReleaseNotes";
import {
  getUpdateCheckPreference,
  runUpdateCheck,
  setUpdateCheckPreference,
  setUpdateDialogOpen,
  useUpdateCheckPreference,
  useUpdateDialogOpen,
  useUpdateStatus,
} from "./updates";

/** Wait after start-up before the first check, so it never slows the launch. */
const FIRST_CHECK_DELAY_MS = 5_000;
/** Then check again while the app stays open. */
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

interface UpdatesProps {
  /** Wait to ask while the tour is open. */
  tourOpen: boolean;
  /** Shows the "new version" notice. */
  onUpdateFound: (info: UpdateInfo) => void;
}

/**
 * The update flow: asks once whether the app may check for updates, checks at
 * start-up and twice a day when allowed, and shows the update dialog.
 */
export function Updates({ tourOpen, onUpdateFound }: UpdatesProps) {
  const preference = useUpdateCheckPreference();
  const dialogOpen = useUpdateDialogOpen();
  const status = useUpdateStatus();
  const [askLater, setAskLater] = useState(false);
  const notify = useRef(onUpdateFound);
  notify.current = onUpdateFound;

  useEffect(() => {
    if (preference !== "on") return;
    const check = () => {
      void runUpdateCheck().then((result) => {
        // The choice may have changed while the check ran.
        if (result.kind === "available" && getUpdateCheckPreference() === "on") notify.current(result.info);
      });
    };
    const first = setTimeout(check, FIRST_CHECK_DELAY_MS);
    const repeat = setInterval(check, CHECK_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(repeat);
    };
  }, [preference]);

  const closeDialog = useCallback(() => setUpdateDialogOpen(false), []);

  return (
    <>
      {preference === null && !tourOpen && !askLater && (
        <UpdateConsentDialog onClose={() => setAskLater(true)} />
      )}
      {dialogOpen && status.kind === "available" && <UpdateDialog info={status.info} onClose={closeDialog} />}
    </>
  );
}

/** Asked once: the app works offline, so going online is the user's choice. */
function UpdateConsentDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      title={t("updateConsentTitle")}
      icon={<RefreshIcon />}
      description={t("updateConsentDescription")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={() => setUpdateCheckPreference("off")}>
            {t("updateConsentDecline")}
          </button>
          <button type="button" className="button primary" onClick={() => setUpdateCheckPreference("on")}>
            {t("updateConsentAccept")}
          </button>
        </>
      }
    >
      <p className="settings-description">{t("updateConsentPrivacy")}</p>
    </Dialog>
  );
}

function progressText(progress: InstallProgress | null): string {
  if (!progress) return t("updatePreparing");
  switch (progress.event) {
    case "downloading":
      return progress.total
        ? format("updateDownloadingPercent", {
            percent: String(Math.min(100, Math.floor((progress.downloaded / progress.total) * 100))),
          })
        : t("updateDownloading");
    case "backingUp":
      return t("updateBackingUp");
    case "installing":
      return t("updateInstalling");
  }
}

/** The new version's notes, and the button that installs it. */
function UpdateDialog({ info, onClose }: { info: UpdateInfo; onClose: () => void }) {
  const language = useLanguage();
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const install = async () => {
    setInstalling(true);
    setError(null);
    setProgress(null);
    try {
      // Nothing typed is lost when the app restarts.
      await autosaver.flushAll();
      await installUpdate(setProgress);
    } catch (err) {
      console.error(err);
      setError(translateError(err));
      setInstalling(false);
    }
  };

  const notes = info.notes ? notesForLanguage(info.notes, language) : "";
  const published = info.date ? formatTemplateDate(new Date(info.date)) : null;
  const percent =
    progress?.event === "downloading" && progress.total ? (progress.downloaded / progress.total) * 100 : null;

  return (
    <Dialog
      title={format("updateTitle", { version: info.version })}
      icon={<DownloadIcon />}
      className="update-dialog"
      description={
        published
          ? format("updateDescriptionDate", { current: info.currentVersion, date: published })
          : format("updateDescription", { current: info.currentVersion })
      }
      // Closing while it installs would hide the progress, not stop it.
      onClose={installing ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose} disabled={installing}>
            {t("updateLater")}
          </button>
          <button type="button" className="button primary" onClick={() => void install()} disabled={installing}>
            <DownloadIcon />
            {t(error ? "updateRetry" : "updateInstall")}
          </button>
        </>
      }
    >
      {notes ? (
        <div className="update-notes">
          <ReleaseNotes markdown={notes} />
        </div>
      ) : (
        <p className="settings-description">{t("updateNoNotes")}</p>
      )}
      {installing ? (
        <div className="update-progress" role="status">
          <div className="update-progress-text">{progressText(progress)}</div>
          <div className={percent === null ? "update-progress-bar indeterminate" : "update-progress-bar"}>
            <span style={percent === null ? undefined : { width: `${percent}%` }} />
          </div>
        </div>
      ) : error ? (
        <p className="update-error" role="alert">
          {error} {t("updateErrorHint")}
        </p>
      ) : (
        <p className="settings-description">
          {t("updateBackupNote")}
          {info.needsAdmin && ` ${t("updateAdminNote")}`}
        </p>
      )}
    </Dialog>
  );
}
