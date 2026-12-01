import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { appInfo, type AppInfo } from "../api/app";
import {
  format,
  LANGUAGES,
  setLanguage,
  t,
  useLanguage,
  type Language,
  type MessageKey,
} from "../i18n";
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
  PencilIcon,
  PlugIcon,
  SlidersIcon,
  SunIcon,
} from "../sidebar/icons";
import { CUSTOM_THEME_DEFAULTS, type CustomTheme } from "../customTheme";
import type { ThemePreference } from "../theme";
import { SettingRow } from "../ui/SettingRow";
import { IntegrationsSection } from "./IntegrationsSection";
// The MIT license requires its notice to ship with the app icon (see THIRD_PARTY_NOTICES.md).
import fluentEmojiLicense from "../../licenses/fluent-emoji.txt?raw";

type SectionId = "general" | "data" | "integrations" | "about";

const SECTIONS: { id: SectionId; label: MessageKey; icon: ReactNode }[] = [
  { id: "general", label: "general", icon: <SlidersIcon /> },
  { id: "integrations", label: "integrations", icon: <PlugIcon /> },
  { id: "data", label: "data", icon: <DatabaseIcon /> },
  { id: "about", label: "about", icon: <InfoIcon /> },
];

const THEME_OPTIONS: { value: ThemePreference; label: MessageKey; icon: ReactNode }[] = [
  { value: "light", label: "themeLight", icon: <SunIcon /> },
  { value: "dark", label: "themeDark", icon: <MoonIcon /> },
  { value: "system", label: "themeSystem", icon: <MonitorIcon /> },
  { value: "dracula", label: "themeDracula", icon: <PaletteIcon /> },
  { value: "nord", label: "themeNord", icon: <PaletteIcon /> },
  { value: "gruvbox", label: "themeGruvbox", icon: <PaletteIcon /> },
  { value: "solarized", label: "themeSolarized", icon: <PaletteIcon /> },
  { value: "catppuccin-latte", label: "themeCatppuccinLatte", icon: <PaletteIcon /> },
  { value: "catppuccin-mocha", label: "themeCatppuccinMocha", icon: <PaletteIcon /> },
  { value: "rose-pine", label: "themeRosePine", icon: <PaletteIcon /> },
  { value: "rose-pine-dawn", label: "themeRosePineDawn", icon: <PaletteIcon /> },
  { value: "tokyo-night", label: "themeTokyoNight", icon: <PaletteIcon /> },
  { value: "sakura", label: "themeSakura", icon: <PaletteIcon /> },
  { value: "sakura-night", label: "themeSakuraNight", icon: <PaletteIcon /> },
  { value: "custom", label: "themeCustom", icon: <PencilIcon /> },
];

interface SettingsDialogProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  customTheme: CustomTheme;
  onCustomThemeChange: (theme: CustomTheme) => void;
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
  const [section, setSection] = useState<SectionId>("general");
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
            {section === "general" && <GeneralSection {...props} />}
            {section === "data" && <DataSection {...props} info={info} />}
            {section === "integrations" && <IntegrationsSection info={info} />}
            {section === "about" && <AboutSection info={info} />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Name of each language in that language, and a short code for its tile. */
const LANGUAGE_OPTIONS: Record<Language, { name: MessageKey; code: string }> = {
  "pt-BR": { name: "languageNamePtBR", code: "PT" },
  en: { name: "languageNameEn", code: "EN" },
};

function GeneralSection(props: SettingsDialogProps) {
  return (
    <>
      <LanguageGroup />
      <ThemeGroup {...props} />
    </>
  );
}

function LanguageGroup() {
  const language = useLanguage();
  return (
    <section className="settings-group">
      <h3>{t("language")}</h3>
      <p className="settings-description">{t("languageDescription")}</p>
      <div className="setting-rows language-options" role="radiogroup" aria-label={t("language")}>
        {LANGUAGES.map((option) => {
          const selected = option === language;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              lang={option}
              className={selected ? "setting-row language-option selected" : "setting-row language-option"}
              onClick={() => setLanguage(option)}
            >
              <span className="icon-tile language-code">{LANGUAGE_OPTIONS[option].code}</span>
              <span className="setting-row-text setting-row-title">{t(LANGUAGE_OPTIONS[option].name)}</span>
              {selected && (
                <span className="language-check">
                  <CheckIcon />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The preview card of the custom theme, in its current colors. */
function customPreviewStyle(theme: CustomTheme): CSSProperties {
  return {
    background: theme.sidebar,
    "--preview-window": theme.background,
    "--preview-sidebar": theme.sidebar,
    "--preview-line": theme.accent,
  } as CSSProperties;
}

const CUSTOM_COLORS: {
  key: "background" | "sidebar" | "text" | "accent";
  label: MessageKey;
  description: MessageKey;
}[] = [
  { key: "background", label: "customColorBackground", description: "customColorBackgroundDescription" },
  { key: "sidebar", label: "customColorSidebar", description: "customColorSidebarDescription" },
  { key: "text", label: "customColorText", description: "customColorTextDescription" },
  { key: "accent", label: "customColorAccent", description: "customColorAccentDescription" },
];

/** Base scheme and colors of the custom theme; changes apply as they are made. */
function CustomThemeEditor({
  theme,
  onChange,
}: {
  theme: CustomTheme;
  onChange: (theme: CustomTheme) => void;
}) {
  return (
    <div className="custom-theme">
      <div className="setting-rows">
        <SettingRow
          icon={theme.base === "dark" ? <MoonIcon /> : <SunIcon />}
          title={t("customBase")}
          description={t("customBaseDescription")}
          action={
            <div className="segmented" role="radiogroup" aria-label={t("customBase")}>
              {(["light", "dark"] as const).map((base) => (
                <button
                  key={base}
                  type="button"
                  role="radio"
                  aria-checked={theme.base === base}
                  className={theme.base === base ? "selected" : undefined}
                  // A new base starts from its own colors and keeps the accent.
                  onClick={() =>
                    base !== theme.base &&
                    onChange({ ...CUSTOM_THEME_DEFAULTS[base], accent: theme.accent })
                  }
                >
                  {t(base === "light" ? "themeLight" : "themeDark")}
                </button>
              ))}
            </div>
          }
        />
        {CUSTOM_COLORS.map((color) => (
          <SettingRow
            key={color.key}
            icon={<span className="color-dot" style={{ background: theme[color.key] }} />}
            title={t(color.label)}
            description={t(color.description)}
            action={
              <input
                type="color"
                className="color-input"
                value={theme[color.key]}
                aria-label={t(color.label)}
                onChange={(event) => onChange({ ...theme, [color.key]: event.target.value })}
              />
            }
          />
        ))}
      </div>
      <button
        type="button"
        className="button custom-theme-reset"
        onClick={() => onChange({ ...CUSTOM_THEME_DEFAULTS[theme.base] })}
      >
        {t("customReset")}
      </button>
    </div>
  );
}

function ThemeGroup({ theme, onThemeChange, customTheme, onCustomThemeChange }: SettingsDialogProps) {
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
              <span
                className={`theme-preview theme-preview-${option.value}`}
                style={option.value === "custom" ? customPreviewStyle(customTheme) : undefined}
                aria-hidden="true"
              >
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
      {theme === "custom" && (
        <CustomThemeEditor theme={customTheme} onChange={onCustomThemeChange} />
      )}
    </section>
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
      <details className="about-credits">
        <summary>{t("aboutCredits")}</summary>
        <p className="settings-description">{t("aboutIconCredit")}</p>
        <pre>{fluentEmojiLicense}</pre>
      </details>
    </section>
  );
}
