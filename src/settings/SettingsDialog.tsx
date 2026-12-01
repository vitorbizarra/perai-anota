import { useEffect, useState, type ReactNode } from "react";

import { appInfo, type AppInfo } from "../api/app";
import { format, t, type MessageKey } from "../i18n";
import {
  CheckIcon,
  CloseIcon,
  DatabaseIcon,
  DownloadIcon,
  InfoIcon,
  LockIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  SunIcon,
} from "../sidebar/icons";
import type { ThemePreference } from "../theme";

type SectionId = "appearance" | "data" | "about";

const SECTIONS: { id: SectionId; label: MessageKey; icon: ReactNode }[] = [
  { id: "appearance", label: "appearance", icon: <PaletteIcon /> },
  { id: "data", label: "data", icon: <DatabaseIcon /> },
  { id: "about", label: "about", icon: <InfoIcon /> },
];

const THEME_OPTIONS: { value: ThemePreference; label: MessageKey; icon: ReactNode }[] = [
  { value: "light", label: "themeLight", icon: <SunIcon /> },
  { value: "dark", label: "themeDark", icon: <MoonIcon /> },
  { value: "system", label: "themeSystem", icon: <MonitorIcon /> },
];

interface SettingsDialogProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  /** Name of the current workspace, used to describe what gets exported. */
  workspaceName: string;
  canExportAll: boolean;
  busy: boolean;
  onExportAll: () => void;
  onBackup: () => void;
  onClose: () => void;
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { onClose } = props;
  const [section, setSection] = useState<SectionId>("appearance");
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    appInfo()
      .then(setInfo)
      .catch((error: unknown) => console.error("Failed to load app info", error));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];

  return (
    <div className="modal-backdrop centered" onMouseDown={onClose}>
      <div
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("settings")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <nav className="settings-nav" aria-label={t("settings")}>
          <div className="settings-nav-title">{t("settings")}</div>
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === section ? "active" : undefined}
              aria-current={item.id === section ? "page" : undefined}
              onClick={() => setSection(item.id)}
            >
              {item.icon}
              <span>{t(item.label)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-main">
          <header className="settings-header">
            <h2>{t(current.label)}</h2>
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

          <div className="settings-content">
            {section === "appearance" && <AppearanceSection {...props} />}
            {section === "data" && <DataSection {...props} info={info} />}
            {section === "about" && <AboutSection info={info} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function AppearanceSection({ theme, onThemeChange }: SettingsDialogProps) {
  return (
    <section className="settings-group">
      <h3>{t("theme")}</h3>
      <p className="settings-description">{t("themeDescription")}</p>
      <div className="theme-options" role="radiogroup" aria-label={t("theme")}>
        {THEME_OPTIONS.map((option) => {
          const selected = theme === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              className={selected ? "theme-option selected" : "theme-option"}
              onClick={() => onThemeChange(option.value)}
            >
              <span className={`theme-preview theme-preview-${option.value}`} aria-hidden="true">
                <span className="theme-preview-window">
                  <span className="theme-preview-sidebar" />
                  <span className="theme-preview-lines">
                    <span />
                    <span />
                    <span />
                  </span>
                </span>
                {selected && (
                  <span className="theme-check">
                    <CheckIcon />
                  </span>
                )}
              </span>
              <span className="theme-label">
                {option.icon}
                {t(option.label)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

interface SettingRowProps {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}

function SettingRow({ icon, title, description, action }: SettingRowProps) {
  return (
    <div className="setting-row">
      <span className="setting-row-icon">{icon}</span>
      <div className="setting-row-text">
        <div className="setting-row-title">{title}</div>
        <div className="settings-description">{description}</div>
      </div>
      <div className="setting-row-action">{action}</div>
    </div>
  );
}

function DataSection(props: SettingsDialogProps & { info: AppInfo | null }) {
  const { workspaceName, canExportAll, busy, onExportAll, onBackup, info } = props;
  return (
    <>
      <section className="settings-group">
        <h3>{t("dataActions")}</h3>
        <div className="setting-rows">
          <SettingRow
            icon={<DownloadIcon />}
            title={t("exportAll")}
            description={format("exportAllDescription", { workspace: workspaceName })}
            action={
              <button
                type="button"
                className="button"
                onClick={onExportAll}
                disabled={busy || !canExportAll}
              >
                <DownloadIcon />
                {t("export")}
              </button>
            }
          />
          <SettingRow
            icon={<DatabaseIcon />}
            title={t("backup")}
            description={t("backupDescription")}
            action={
              <button type="button" className="button" onClick={onBackup} disabled={busy}>
                <DatabaseIcon />
                {t("backupAction")}
              </button>
            }
          />
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("storage")}</h3>
        <div className="storage-card">
          <LockIcon />
          <div>
            <div className="setting-row-title">{t("storageTitle")}</div>
            <p className="settings-description">{t("storageDescription")}</p>
            {info?.databasePath && (
              <code className="storage-path" title={info.databasePath}>
                {info.databasePath}
              </code>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function AboutSection({ info }: { info: AppInfo | null }) {
  const facts: MessageKey[] = ["aboutLocal", "aboutNoAccount", "aboutNoTelemetry", "aboutOpenSource"];
  return (
    <section className="settings-group about">
      <div className="about-name">{t("appName")}</div>
      {info && <div className="about-version">{format("aboutVersion", { version: info.version })}</div>}
      <p className="settings-description">{t("aboutDescription")}</p>
      <ul className="about-facts">
        {facts.map((fact) => (
          <li key={fact}>
            <CheckIcon />
            {t(fact)}
          </li>
        ))}
      </ul>
    </section>
  );
}
