// Start screen preferences, kept on this computer only (localStorage) like the
// other view preferences. Components re-render when they change.

import { useSyncExternalStore } from "react";

/** Sections of the start screen the user can hide. */
export type HomeSection = "recent" | "templates";

const STORAGE_KEYS: Record<HomeSection, string> = {
  recent: "perai-anota.home.recentHidden",
  templates: "perai-anota.home.templatesHidden",
};

const hidden: Record<HomeSection, boolean> = {
  recent: localStorage.getItem(STORAGE_KEYS.recent) === "true",
  templates: localStorage.getItem(STORAGE_KEYS.templates) === "true",
};
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the start screen leaves out this section. */
export function useHomeSectionHidden(section: HomeSection): boolean {
  return useSyncExternalStore(subscribe, () => hidden[section]);
}

export function setHomeSectionHidden(section: HomeSection, value: boolean): void {
  if (hidden[section] === value) return;
  hidden[section] = value;
  localStorage.setItem(STORAGE_KEYS[section], String(value));
  for (const listener of listeners) listener();
}
