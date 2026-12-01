import { useEffect, type ReactNode } from "react";

import { t, type MessageKey } from "../i18n";
import type { ThemePreference } from "../theme";

const THEME_OPTIONS: [ThemePreference, MessageKey][] = [
  ["light", "themeLight"],
  ["dark", "themeDark"],
  ["system", "themeSystem"],
];

interface SettingsDialogProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onClose: () => void;
  /** Extra sections rendered below the appearance settings. */
  children?: ReactNode;
}

export function SettingsDialog({ theme, onThemeChange, onClose, children }: SettingsDialogProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="settings-title">{t("settings")}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t("dismiss")}
          </button>
        </div>

        <section className="settings-section">
          <h3>{t("appearance")}</h3>
          <div className="segmented" role="radiogroup" aria-label={t("theme")}>
            {THEME_OPTIONS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                className={theme === value ? "active" : undefined}
                onClick={() => onThemeChange(value)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </section>

        {children}
      </div>
    </div>
  );
}
