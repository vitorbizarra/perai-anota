// Text and layout preferences: the font and size of page text, how dense the
// layout is, and what pages show at their end: their word count and reading
// time, and links to the previous and next pages. Kept on this computer only (localStorage) like the theme, and
// applied as data attributes on <html> that App.css reads.

import { useSyncExternalStore } from "react";

export const PAGE_FONTS = ["default", "serif", "mono"] as const;
export const TEXT_SIZES = ["small", "default", "large"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;

export interface Appearance {
  /** Font of the page title and text. */
  font: (typeof PAGE_FONTS)[number];
  /** Size of the page text; headings scale with it. */
  textSize: (typeof TEXT_SIZES)[number];
  /** Spacing between blocks, sidebar rows and around the page. */
  density: (typeof DENSITIES)[number];
  /** The word count and reading time at a page's end. */
  pageStats: boolean;
  /** Buttons to the previous and next pages, in the sidebar's order, at a page's end. */
  pageSequence: boolean;
}

export const APPEARANCE_DEFAULTS: Appearance = {
  font: "default",
  textSize: "default",
  density: "comfortable",
  pageStats: true,
  pageSequence: true,
};
const ALLOWED: { [K in keyof Appearance]: readonly Appearance[K][] } = {
  font: PAGE_FONTS,
  textSize: TEXT_SIZES,
  density: DENSITIES,
  pageStats: [true, false],
  pageSequence: [true, false],
};
const STORAGE_KEY = "perai-anota.appearance";

function load(): Appearance {
  const appearance = { ...APPEARANCE_DEFAULTS };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    for (const key of Object.keys(APPEARANCE_DEFAULTS) as (keyof Appearance)[]) {
      if ((ALLOWED[key] as readonly unknown[]).includes(stored[key])) {
        (appearance as Record<string, unknown>)[key] = stored[key];
      }
    }
  } catch {
    // A damaged value just means the defaults.
  }
  return appearance;
}

let current: Appearance = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Writes the preferences to <html>, where App.css picks them up. */
export function applyAppearance(): void {
  const root = document.documentElement;
  root.dataset.pageFont = current.font;
  root.dataset.textSize = current.textSize;
  root.dataset.density = current.density;
}

export function getAppearance(): Appearance {
  return current;
}

/** The current preferences; components using them re-render when one changes. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, getAppearance);
}

export function setAppearance<K extends keyof Appearance>(key: K, value: Appearance[K]): void {
  if (current[key] === value) return;
  current = { ...current, [key]: value };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  applyAppearance();
  for (const listener of listeners) listener();
}
