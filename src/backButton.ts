import { useEffect, useRef, useState } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import type { PluginListener } from "@tauri-apps/api/core";

import { IS_MOBILE } from "./platform";

/**
 * Android's back button (or gesture). While some part of the app has
 * something to undo with it (a dialog, the drawer, a page to go back to) the
 * app takes the press; otherwise nobody listens, and the system does what it
 * always does: the app goes to the background.
 */
type Handler = () => void;

/** The parts that want the press, the last one first. */
const handlers: Handler[] = [];
let listener: Promise<PluginListener> | null = null;

function listenWhileWanted() {
  if (handlers.length > 0 && !listener) {
    listener = onBackButtonPress(() => handlers[handlers.length - 1]?.());
    listener.catch((error: unknown) => console.error("Failed to listen for the back button", error));
  } else if (handlers.length === 0 && listener) {
    const stopping = listener;
    listener = null;
    void stopping.then((current) => current.unregister()).catch(() => {});
  }
}

/**
 * Takes the back button while `handler` is not null: on a phone, a press calls
 * it, unless something that took the button later wants the press first.
 */
export function useBackButton(handler: Handler | null) {
  const latest = useRef(handler);
  latest.current = handler;
  const wanted = handler !== null;

  useEffect(() => {
    if (!IS_MOBILE || !wanted) return;
    const entry: Handler = () => latest.current?.();
    handlers.push(entry);
    listenWhileWanted();
    return () => {
      handlers.splice(handlers.indexOf(entry), 1);
      listenWhileWanted();
    };
  }, [wanted]);
}

/** What Escape does: the dialogs and menus close on it. */
export function pressEscape() {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

/** The menus and popovers that close with Escape. */
export const POPOVERS =
  ".menu, .label-picker, .label-filter-popover, .cover-picker, .emoji-picker, .math-editor";

/**
 * Whether a menu or popover is open, on a phone: back closes it before
 * anything else, as Escape does.
 */
export function useMenuOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!IS_MOBILE) return;
    const observer = new MutationObserver(() => setOpen(document.querySelector(POPOVERS) !== null));
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return open;
}
