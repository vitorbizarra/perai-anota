import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** Light and dark, plus color palettes built on one of them. */
export type ThemePreference =
  | "light"
  | "dark"
  | "system"
  | "dracula"
  | "nord"
  | "gruvbox"
  | "solarized"
  | "catppuccin-latte"
  | "catppuccin-mocha"
  | "rose-pine"
  | "rose-pine-dawn"
  | "tokyo-night"
  | "sakura"
  | "sakura-night";
export type ResolvedTheme = "light" | "dark";

/**
 * Palettes and the scheme each one builds on. A palette keeps every rule of its
 * scheme and only swaps the colors (see `data-palette` in App.css).
 */
const PALETTES: Partial<Record<ThemePreference, ResolvedTheme>> = {
  dracula: "dark",
  nord: "dark",
  gruvbox: "dark",
  solarized: "light",
  "catppuccin-latte": "light",
  "catppuccin-mocha": "dark",
  "rose-pine": "dark",
  "rose-pine-dawn": "light",
  "tokyo-night": "dark",
  "sakura": "light",
  "sakura-night": "dark",
};

const STORAGE_KEY = "perai-anota.theme";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

export function loadThemePreference(): ThemePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" || (stored !== null && stored in PALETTES)
    ? (stored as ThemePreference)
    : "system";
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") return darkQuery.matches ? "dark" : "light";
  return PALETTES[preference] ?? (preference as ResolvedTheme);
}

/** Applies the theme to the page and the native window (title bar). */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  if (preference in PALETTES) root.dataset.palette = preference;
  else delete root.dataset.palette;
  getCurrentWindow()
    .setTheme(preference === "system" ? null : resolved)
    .catch((error: unknown) => console.error("Failed to set window theme", error));
  return resolved;
}

/** The user's theme preference, persisted locally, and the scheme it resolves to. */
export function useTheme() {
  const [preference, setPreference] = useState(loadThemePreference);
  const [resolved, setResolved] = useState(() => resolveTheme(preference));

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, preference);
    setResolved(applyTheme(preference));
    if (preference !== "system") return;
    const handleChange = () => setResolved(applyTheme("system"));
    darkQuery.addEventListener("change", handleChange);
    return () => darkQuery.removeEventListener("change", handleChange);
  }, [preference]);

  return { preference, setPreference, resolved };
}
