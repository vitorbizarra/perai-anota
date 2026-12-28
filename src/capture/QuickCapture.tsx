import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { getBackgroundSettings, quickCapture, showMainWindow, type Inbox } from "../api/background";
import { listWorkspaces, type Workspace } from "../api/workspaces";
import { t, useLanguage } from "../i18n";
import { translateError } from "../i18n/errors";
import { CheckIcon, ChevronIcon, CloseIcon, InboxIcon } from "../sidebar/icons";
import { WorkspaceAvatar, workspaceLabel } from "../sidebar/WorkspaceAvatar";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const SAVE_SHORTCUT = IS_MAC ? "⌘↵" : "Ctrl+Enter";
/** How long "Saved" shows before the window hides. */
const SAVED_MS = 700;

/**
 * The quick capture window's content: a box for a note in Markdown, saved to
 * the end of the inbox page of the workspace chosen at the bottom (the one
 * chosen last, at first). The window hides, keeping the draft, on Escape or
 * when another window takes the focus.
 */
export function QuickCapture() {
  useLanguage();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const workspace = workspaces.find((w) => w.id === workspaceId);

  const hide = () => {
    void getCurrentWindow().hide();
  };

  useEffect(() => {
    textareaRef.current?.focus();
    // Each time the window shows: the workspaces may have changed, and it
    // starts on the workspace the last note went to.
    const load = () => {
      listWorkspaces()
        .then(setWorkspaces)
        .catch(() => {});
      getBackgroundSettings()
        .then((settings) => {
          setInboxes(settings.inboxes);
          setWorkspaceId(settings.captureWorkspaceId);
        })
        .catch(() => {});
    };
    load();
    const unlistenShown = listen("capture-shown", () => {
      setSaved(false);
      setError(null);
      setPickerOpen(false);
      load();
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
      const id = await quickCapture(text, t("inboxDefaultTitle"), workspaceId);
      setInboxes((current) => [
        ...current.filter((inbox) => inbox.workspaceId !== workspaceId),
        ...(workspaceId !== null ? [{ workspaceId, pageId: id, title: "", locked: false }] : []),
      ]);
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

  // The workspace menu closes on Escape (before the window does) and on a
  // click outside it.
  useEffect(() => {
    if (!pickerOpen) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setPickerOpen(false);
      textareaRef.current?.focus();
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) setPickerOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [pickerOpen]);

  const chooseWorkspace = (id: number) => {
    setWorkspaceId(id);
    setPickerOpen(false);
    textareaRef.current?.focus();
  };

  const openInbox = () => {
    const id = inboxes.find((inbox) => inbox.workspaceId === workspaceId)?.pageId ?? null;
    hide();
    void showMainWindow(id);
  };

  return (
    <div className="capture">
      <header className="capture-header" data-tauri-drag-region>
        <span className="capture-title" data-tauri-drag-region>
          <img className="capture-logo" src="/splash-pear.png" alt="" draggable={false} />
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
        <div className="capture-footer-start">
          {workspaces.length > 1 && (
            <div className="capture-workspace" ref={pickerRef}>
              <button
                type="button"
                className="capture-workspace-button"
                aria-haspopup="menu"
                aria-expanded={pickerOpen}
                aria-label={t("captureWorkspace")}
                title={t("captureWorkspace")}
                onClick={() => setPickerOpen((open) => !open)}
              >
                <WorkspaceAvatar workspace={workspace} />
                <span className="capture-workspace-name">{workspaceLabel(workspace)}</span>
                <ChevronIcon expanded />
              </button>
              {pickerOpen && (
                <div className="capture-workspace-menu" role="menu" aria-label={t("captureWorkspace")}>
                  {workspaces.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={w.id === workspaceId}
                      className="capture-workspace-item"
                      onClick={() => chooseWorkspace(w.id)}
                    >
                      <WorkspaceAvatar workspace={w} />
                      <span className="capture-workspace-name">{workspaceLabel(w)}</span>
                      {w.id === workspaceId && <CheckIcon />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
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
        </div>
        <button type="button" className="button primary" disabled={busy || !text.trim()} onClick={() => void save()}>
          {t("captureSave")}
          <kbd>{SAVE_SHORTCUT}</kbd>
        </button>
      </footer>
    </div>
  );
}
