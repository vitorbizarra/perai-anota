import { invoke } from "@tauri-apps/api/core";

/** Mirrors `background::BackgroundInfo` in Rust. */
export interface BackgroundSettings {
  /** Closing the window keeps the app running in the tray. */
  closeToTray: boolean;
  /** The global shortcut opens the quick capture window. */
  quickCapture: boolean;
  /** As the global shortcut plugin writes it: "CommandOrControl+Alt+N". */
  shortcut: string;
  /** The inbox pages that exist, one per workspace at most; a workspace without one gets it with its first note. */
  inboxes: Inbox[];
  /** The workspace the next quick note goes to: the one chosen last. */
  captureWorkspaceId: number | null;
  /** Whether the app starts with the system. */
  autostart: boolean;
}

/** Mirrors `background::Inbox` in Rust: a workspace's inbox page. */
export interface Inbox {
  workspaceId: number;
  pageId: number;
  title: string;
  /** Private while locked: the title comes empty. */
  locked: boolean;
}

/** Last settings read or written, for the close button, which cannot wait for them. */
let current: BackgroundSettings | null = null;
const listeners = new Set<(settings: BackgroundSettings) => void>();

function remember(settings: BackgroundSettings): BackgroundSettings {
  current = settings;
  for (const listener of listeners) listener(settings);
  return settings;
}

export function cachedBackgroundSettings(): BackgroundSettings | null {
  return current;
}

/** Calls `listener` whenever the settings change; returns a function that stops it. */
export function onBackgroundSettings(listener: (settings: BackgroundSettings) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function getBackgroundSettings(): Promise<BackgroundSettings> {
  return remember(await invoke<BackgroundSettings>("get_background_settings"));
}

/** Rejects, changing nothing, when the shortcut is not valid or another app uses it. */
export async function setBackgroundSettings(
  settings: Pick<BackgroundSettings, "closeToTray" | "quickCapture" | "shortcut">,
): Promise<BackgroundSettings> {
  return remember(await invoke<BackgroundSettings>("set_background_settings", settings));
}

/** Turns starting with the system on or off; resolves to whether it is on. */
export async function setAutostart(enabled: boolean): Promise<boolean> {
  const autostart = await invoke<boolean>("set_autostart", { enabled });
  if (current) remember({ ...current, autostart });
  return autostart;
}

/** Makes a page the inbox of its workspace, or (`inbox` false) stops it being one. */
export async function setInboxPage(pageId: number, inbox: boolean): Promise<BackgroundSettings> {
  return remember(await invoke<BackgroundSettings>("set_inbox_page", { pageId, inbox }));
}

/** The tray menu's words, in the language the app shows. */
export function setTrayLabels(labels: { open: string; capture: string; quit: string }): Promise<void> {
  return invoke("set_tray_labels", { labels });
}

/**
 * Adds a quick note (Markdown) to the inbox page of a workspace (null: the one
 * chosen last), which is kept for the next note; resolves to the page's id.
 */
export function quickCapture(text: string, inboxTitle: string, workspaceId: number | null): Promise<number> {
  return invoke("quick_capture", { text, inboxTitle, workspaceId });
}

/** Brings the main window back, opening page `pageId` if given. */
export function showMainWindow(pageId: number | null = null): Promise<void> {
  return invoke("show_main_window", { pageId });
}

/** Quits the app; call after writing pending edits. */
export function quitApp(): Promise<void> {
  return invoke("quit_app");
}

/** The shortcut as the keyboard shows it: "Ctrl+Alt+N", or "⌘⌥N" on a Mac. */
export function shortcutLabel(shortcut: string): string {
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
  const names: Record<string, string> = mac
    ? { commandorcontrol: "⌘", cmdorctrl: "⌘", command: "⌘", control: "⌃", ctrl: "⌃", alt: "⌥", option: "⌥", shift: "⇧", super: "⌘" }
    : { commandorcontrol: "Ctrl", cmdorctrl: "Ctrl", control: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift", super: "Win" };
  const keys = shortcut.split("+").map((part) => {
    const name = names[part.toLowerCase()];
    if (name) return name;
    return part.replace(/^Key(?=[A-Z]$)/, "").replace(/^Digit(?=\d$)/, "");
  });
  return keys.join(mac ? "" : "+");
}

/**
 * The shortcut a key press makes, as the global shortcut plugin reads it, or
 * null while only modifiers are held or without Ctrl, Alt or the Windows key
 * (a shortcut of letters alone would take them from every other app); the
 * Windows key belongs to the system.
 */
export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(event.key)) return null;
  const code = event.code;
  const key = /^Key[A-Z]$/.test(code)
    ? code.slice(3)
    : /^Digit\d$/.test(code)
      ? code.slice(5)
      : /^F\d{1,2}$/.test(code) || ["Space", "Enter", "Backquote", "Period", "Comma", "Slash", "Semicolon"].includes(code)
        ? code
        : null;
  if (!key) return null;
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
  if (!event.ctrlKey && !event.altKey && !(mac && event.metaKey)) return null;
  const parts: string[] = [];
  if (mac ? event.metaKey : event.ctrlKey) parts.push("CommandOrControl");
  if (mac && event.ctrlKey) parts.push("Control");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}
