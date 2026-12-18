import { useSyncExternalStore } from "react";

/**
 * Running on a phone or tablet (the Android build). There the app has one
 * screen instead of a window, shows one page at a time with no tabs, is used
 * by touch, and leaves out what only a desktop has (the tray, quick capture,
 * updates, AI assistants' settings, printing).
 */
export const IS_MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);

/**
 * Below this width or height a phone or tablet uses the phone layout: the
 * sidebar is a drawer, the screens take one column and dialogs fill the
 * screen. A tablet, an unfolded phone or a wide split screen keeps the
 * desktop's layout; a phone turned sideways, too short for it, does not.
 * They are Android's "expanded" width and "medium" height classes.
 */
const NARROW_QUERY = "(max-width: 839.98px), (max-height: 479.98px)";

const narrowMedia = IS_MOBILE ? window.matchMedia(NARROW_QUERY) : null;

/** Whether the phone layout is in use: a phone or tablet's narrow screen. */
export function isNarrow(): boolean {
  return narrowMedia?.matches ?? false;
}

function subscribeNarrow(onChange: () => void): () => void {
  narrowMedia?.addEventListener("change", onChange);
  return () => narrowMedia?.removeEventListener("change", onChange);
}

/** isNarrow, kept current as the screen turns, unfolds or splits. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, isNarrow);
}

/** Keeps the `narrow` class on <html> for the phone layout's styles. */
export function trackNarrowClass(): void {
  const apply = () => document.documentElement.classList.toggle("narrow", isNarrow());
  apply();
  subscribeNarrow(apply);
}
