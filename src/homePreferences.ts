// Start screen preferences, kept on this computer only (localStorage) like the
// other view preferences. Components re-render when they change.

import { useSyncExternalStore } from "react";

const TEMPLATES_HIDDEN_KEY = "perai-anota.home.templatesHidden";

let templatesHidden = localStorage.getItem(TEMPLATES_HIDDEN_KEY) === "true";
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the start screen leaves out the "Start from a template" section. */
export function useTemplatesHidden(): boolean {
  return useSyncExternalStore(subscribe, () => templatesHidden);
}

export function setTemplatesHidden(hidden: boolean): void {
  if (hidden === templatesHidden) return;
  templatesHidden = hidden;
  localStorage.setItem(TEMPLATES_HIDDEN_KEY, String(hidden));
  for (const listener of listeners) listener();
}
