import { useEffect, useState } from "react";

import {
  getBackgroundSettings,
  onBackgroundSettings,
  setAutostart,
  setBackgroundSettings,
  shortcutFromEvent,
  shortcutLabel,
  type BackgroundSettings,
} from "../api/background";
import { listWorkspaces, type Workspace } from "../api/workspaces";
import { t } from "../i18n";
import { translateError } from "../i18n/errors";
import { ArrowRightIcon, InboxIcon, KeyboardIcon, NoteIcon, PowerIcon, TrayIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";
import { Switch } from "../ui/Switch";
import { workspaceLabel } from "../sidebar/WorkspaceAvatar";

interface BackgroundSectionProps {
  /** Opens a page, such as the inbox, closing the settings. */
  onOpenPage: (id: number) => void;
}

/** Settings › Background: the tray, starting with the system and quick notes. */
export function BackgroundSection({ onOpenPage }: BackgroundSectionProps) {
  const [settings, setSettings] = useState<BackgroundSettings | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  useEffect(() => {
    listWorkspaces()
      .then(setWorkspaces)
      .catch(() => {});
    getBackgroundSettings().then(setSettings).catch((e: unknown) => setError(translateError(e)));
    return onBackgroundSettings(setSettings);
  }, []);

  const change = (next: Partial<Pick<BackgroundSettings, "closeToTray" | "quickCapture" | "shortcut">>) => {
    if (!settings) return;
    setError(null);
    setBackgroundSettings({
      closeToTray: next.closeToTray ?? settings.closeToTray,
      quickCapture: next.quickCapture ?? settings.quickCapture,
      shortcut: next.shortcut ?? settings.shortcut,
    }).catch((e: unknown) => setError(translateError(e)));
  };

  // While recording, the next key press with Ctrl or Alt becomes the shortcut;
  // Escape gives up. Captured first, so the dialog does not close on Escape.
  useEffect(() => {
    if (!recording) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecording(false);
        return;
      }
      const shortcut = shortcutFromEvent(event);
      if (!shortcut) return;
      setRecording(false);
      change({ shortcut });
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  });

  if (!settings) return error ? <p className="settings-error">{error}</p> : null;

  return (
    <>
      <section className="settings-group">
        <h3>{t("backgroundTitle")}</h3>
        <p className="settings-description">{t("backgroundDescription")}</p>
        <div className="setting-rows">
          <SettingRow
            icon={<TrayIcon />}
            title={t("closeToTray")}
            description={t("closeToTrayDescription")}
            action={
              <Switch
                label={t("closeToTray")}
                checked={settings.closeToTray}
                onChange={(closeToTray) => change({ closeToTray })}
              />
            }
          />
          <SettingRow
            icon={<PowerIcon />}
            title={t("autostart")}
            description={t(settings.closeToTray ? "autostartDescriptionTray" : "autostartDescription")}
            action={
              <Switch
                label={t("autostart")}
                checked={settings.autostart}
                onChange={(enabled) => {
                  setError(null);
                  setAutostart(enabled).catch((e: unknown) => setError(translateError(e)));
                }}
              />
            }
          />
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("quickCaptureTitle")}</h3>
        <p className="settings-description">{t("quickCaptureDescription")}</p>
        <div className="setting-rows">
          <SettingRow
            icon={<NoteIcon />}
            title={t("quickCaptureEnabled")}
            description={t("quickCaptureEnabledDescription")}
            action={
              <Switch
                label={t("quickCaptureEnabled")}
                checked={settings.quickCapture}
                onChange={(quickCapture) => change({ quickCapture })}
              />
            }
          />
          <SettingRow
            icon={<KeyboardIcon />}
            title={t("quickCaptureShortcut")}
            description={t(recording ? "quickCaptureRecording" : "quickCaptureShortcutDescription")}
            action={
              <div className="shortcut-action">
                {!recording && <kbd>{shortcutLabel(settings.shortcut)}</kbd>}
                <button
                  type="button"
                  className={recording ? "button primary" : "button"}
                  disabled={!settings.quickCapture}
                  onClick={() => setRecording((value) => !value)}
                >
                  {t(recording ? "cancel" : "quickCaptureChange")}
                </button>
              </div>
            }
          />
          {settings.inboxes.length === 0 ? (
            <SettingRow icon={<InboxIcon />} title={t("inboxPage")} description={t("inboxPageNone")} action={null} />
          ) : (
            // One per workspace with an inbox page, named after it when there are several.
            settings.inboxes.map((inbox) => (
              <SettingRow
                key={inbox.workspaceId}
                icon={<InboxIcon />}
                title={
                  workspaces.length > 1
                    ? `${t("inboxPage")} · ${workspaceLabel(workspaces.find((w) => w.id === inbox.workspaceId))}`
                    : t("inboxPage")
                }
                description={`${inbox.title || t(inbox.locked ? "privatePage" : "untitledPage")} · ${t("inboxPageHint")}`}
                action={
                  <button type="button" className="button" onClick={() => onOpenPage(inbox.pageId)}>
                    <ArrowRightIcon />
                    {t("inboxPageOpen")}
                  </button>
                }
              />
            ))
          )}
        </div>
        {error && <p className="settings-error">{error}</p>}
      </section>
    </>
  );
}
