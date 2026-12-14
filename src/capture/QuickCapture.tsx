import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { cachedBackgroundSettings, getBackgroundSettings, quickCapture, showMainWindow } from "../api/background";
import { t, useLanguage } from "../i18n";
import { translateError } from "../i18n/errors";
import { CheckIcon, CloseIcon, InboxIcon, PearIcon } from "../sidebar/icons";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const SAVE_SHORTCUT = IS_MAC ? "⌘↵" : "Ctrl+Enter";
/** How long "Saved" shows before the window hides. */
const SAVED_MS = 700;

/**
 * The quick capture window's content: a box for a note in Markdown, saved to
 * the end of the inbox page. The window hides, keeping the draft, on Escape
 * or when another window takes the focus.
 */
export function QuickCapture() {
  useLanguage();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inboxId, setInboxId] = useState<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const hide = () => {
    void getCurrentWindow().hide();
  };

  useEffect(() => {
    textareaRef.current?.focus();
    const loadInbox = () =>
      getBackgroundSettings()
        .then((settings) => setInboxId(settings.inboxTitle !== null ? settings.inboxPageId : null))
        .catch(() => {});
    void loadInbox();
    const unlistenShown = listen("capture-shown", () => {
      setSaved(false);
      setError(null);
      void loadInbox();
      textareaRef.current?.focus();
    });
    // Clicking another window puts the note away, as a popup would.
    const unlistenFocus = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused) hide();
    });
    return () => {
      void unlistenShown.then((stop) => stop());
      void unlistenFocus.then((stop) => stop());
    };
  }, []);

  const save = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const id = await quickCapture(text, t("inboxDefaultTitle"));
      setInboxId(id);
      setText("");
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        hide();
      }, SAVED_MS);
    } catch (e) {
      setError(translateError(e));
    } finally {
      setBusy(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      hide();
    }
  };

  const openInbox = () => {
    const id = inboxId ?? cachedBackgroundSettings()?.inboxPageId ?? null;
    hide();
    void showMainWindow(id);
  };

  return (
    <div className="capture">
      <header className="capture-header" data-tauri-drag-region>
        <span className="capture-title" data-tauri-drag-region>
          <PearIcon />
          {t("trayCapture")}
        </span>
        <button type="button" className="icon-button" onClick={hide} aria-label={t("dismiss")} title={t("dismiss")}>
          <CloseIcon />
        </button>
      </header>
      <textarea
        ref={textareaRef}
        className="capture-text"
        value={text}
        placeholder={t("capturePlaceholder")}
        aria-label={t("trayCapture")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        spellCheck
      />
      <footer className="capture-footer">
        {error ? (
          <span className="capture-error">{error}</span>
        ) : saved ? (
          <span className="capture-saved">
            <CheckIcon />
            {t("captureSaved")}
          </span>
        ) : (
          <button type="button" className="capture-inbox" onClick={openInbox}>
            <InboxIcon />
            {t("captureOpenInbox")}
          </button>
        )}
        <button type="button" className="button primary" disabled={busy || !text.trim()} onClick={() => void save()}>
          {t("captureSave")}
          <kbd>{SAVE_SHORTCUT}</kbd>
        </button>
      </footer>
    </div>
  );
}
