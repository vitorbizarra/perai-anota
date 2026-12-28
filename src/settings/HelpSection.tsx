import { useEffect, useState, type ReactNode } from "react";

import {
  getBackgroundSettings,
  onBackgroundSettings,
  shortcutLabel,
  type BackgroundSettings,
} from "../api/background";
import { openUrl } from "../api/media";
import { t, type MessageKey } from "../i18n";
import { translateError } from "../i18n/errors";
import { AlertIcon, ArrowRightIcon, CodeIcon, FileTextIcon, MapIcon } from "../sidebar/icons";
import { FOCUS_SHORTCUT_LABEL, SEARCH_SHORTCUT_LABEL, SIDEBAR_SHORTCUT_LABEL } from "../sidebar/Sidebar";
import { BACK_SHORTCUT_LABEL, FORWARD_SHORTCUT_LABEL } from "../tabs/NavBar";
import { CLOSE_TAB_SHORTCUT_LABEL, NEW_TAB_SHORTCUT_LABEL, REOPEN_TAB_SHORTCUT_LABEL } from "../tabs/TabBar";
import { SettingRow } from "../ui/SettingRow";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const REPOSITORY = "https://github.com/vitorbizarra/perai-anota";

type Shortcut = { label: MessageKey; keys: string[] };

const SHORTCUTS: { title: MessageKey; items: Shortcut[] }[] = [
  {
    title: "helpShortcutsApp",
    items: [
      { label: "helpShortcutSearch", keys: [SEARCH_SHORTCUT_LABEL] },
      { label: "helpShortcutSidebar", keys: [SIDEBAR_SHORTCUT_LABEL] },
      { label: "helpShortcutBack", keys: [BACK_SHORTCUT_LABEL] },
      { label: "helpShortcutForward", keys: [FORWARD_SHORTCUT_LABEL] },
    ],
  },
  {
    title: "helpShortcutsPage",
    items: [
      { label: "helpShortcutFind", keys: [IS_MAC ? "⌘F" : "Ctrl+F"] },
      { label: "helpShortcutReplace", keys: [IS_MAC ? "⌘H" : "Ctrl+H"] },
      { label: "undo", keys: [IS_MAC ? "⌘Z" : "Ctrl+Z"] },
      { label: "redo", keys: IS_MAC ? ["⇧⌘Z"] : ["Ctrl+Y", "Ctrl+Shift+Z"] },
      { label: "focusMode", keys: [FOCUS_SHORTCUT_LABEL] },
    ],
  },
  {
    title: "helpShortcutsTabs",
    items: [
      { label: "newTab", keys: [NEW_TAB_SHORTCUT_LABEL] },
      { label: "closeTab", keys: [CLOSE_TAB_SHORTCUT_LABEL] },
      { label: "helpShortcutReopenTab", keys: [REOPEN_TAB_SHORTCUT_LABEL] },
      { label: "helpShortcutNextTab", keys: ["Ctrl+Tab"] },
      { label: "helpShortcutPreviousTab", keys: ["Ctrl+Shift+Tab"] },
      { label: "helpShortcutTabNumber", keys: [IS_MAC ? "⌘1…9" : "Ctrl+1…9"] },
    ],
  },
];

const LINKS: { title: MessageKey; description: MessageKey; icon: ReactNode; url: string }[] = [
  {
    title: "helpNewsTitle",
    description: "helpNewsDescription",
    icon: <FileTextIcon />,
    url: `${REPOSITORY}/releases`,
  },
  {
    title: "helpIssueTitle",
    description: "helpIssueDescription",
    icon: <AlertIcon />,
    url: `${REPOSITORY}/issues/new`,
  },
  {
    title: "helpProjectTitle",
    description: "helpProjectDescription",
    icon: <CodeIcon />,
    url: REPOSITORY,
  },
];

/** Settings › Help: the tour, the keyboard shortcuts and the project's pages. */
export function HelpSection({ onStartTour }: { onStartTour: () => void }) {
  const [background, setBackground] = useState<BackgroundSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The quick note's shortcut is the user's choice.
  useEffect(() => {
    getBackgroundSettings()
      .then(setBackground)
      .catch((e: unknown) => console.error("Failed to read the quick note shortcut", e));
    return onBackgroundSettings(setBackground);
  }, []);

  return (
    <>
      <section className="settings-group">
        <h3>{t("helpStart")}</h3>
        <div className="setting-rows">
          <SettingRow
            icon={<MapIcon />}
            title={t("tourRestartTitle")}
            description={t("tourRestartDescription")}
            action={
              <button type="button" className="button" onClick={onStartTour}>
                <MapIcon />
                {t("tourRestartAction")}
              </button>
            }
          />
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("helpShortcuts")}</h3>
        {SHORTCUTS.map((group, index) => (
          <div key={group.title} className="help-shortcuts">
            <h4>{t(group.title)}</h4>
            <dl className="setting-rows">
              {group.items.map((item) => (
                <ShortcutRow key={item.label} label={t(item.label)} keys={item.keys} />
              ))}
              {index === 0 && background?.quickCapture && (
                <ShortcutRow label={t("helpShortcutCapture")} keys={[shortcutLabel(background.shortcut)]} />
              )}
            </dl>
          </div>
        ))}
      </section>

      <section className="settings-group">
        <h3>{t("helpLinks")}</h3>
        <p className="settings-description">{t("helpLinksDescription")}</p>
        <div className="setting-rows">
          {LINKS.map((link) => (
            <SettingRow
              key={link.url}
              icon={link.icon}
              title={t(link.title)}
              description={t(link.description)}
              action={
                <button
                  type="button"
                  className="button"
                  aria-label={`${t("helpOpenLink")}: ${t(link.title)}`}
                  onClick={() => {
                    setError(null);
                    openUrl(link.url).catch((e: unknown) => setError(translateError(e)));
                  }}
                >
                  <ArrowRightIcon />
                  {t("helpOpenLink")}
                </button>
              }
            />
          ))}
        </div>
        {error && <p className="settings-error">{error}</p>}
      </section>
    </>
  );
}

function ShortcutRow({ label, keys }: { label: string; keys: string[] }) {
  return (
    <div className="help-shortcut">
      <dt>{label}</dt>
      <dd>
        {keys.map((key) => (
          <kbd key={key}>{key}</kbd>
        ))}
      </dd>
    </div>
  );
}
