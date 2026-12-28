import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { injectCustomTheme, loadCustomTheme, saveCustomTheme, type CustomTheme } from "./customTheme";
import { saveSplashColors } from "./splash";

/** Light and dark, color palettes built on one of them, and the user's own theme. */
export type ThemePreference =
  | "light"
  | "dark"
  | "system"
  | "custom"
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
/**
 * The theme last shown, the workspace's own or the app's: applied at startup,
 * before the workspaces load, so a workspace with its own theme does not
 * flash the app's first.
 */
const SHOWN_KEY = "perai-anota.shownTheme";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    value === "light" ||
    value === "dark" ||
    value === "system" ||
    value === "custom" ||
    (typeof value === "string" && value in PALETTES)
  );
}

export function loadThemePreference(): ThemePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  return isThemePreference(stored) ? stored : "system";
}

/** The theme to show at startup: the last one shown, else the app's. */
export function loadShownTheme(): ThemePreference {
  const shown = localStorage.getItem(SHOWN_KEY);
  return isThemePreference(shown) ? shown : loadThemePreference();
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") return darkQuery.matches ? "dark" : "light";
  if (preference === "custom") return loadCustomTheme().base;
  return PALETTES[preference] ?? (preference as ResolvedTheme);
}

/** Applies the theme to the page and the native window (title bar). */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  if (preference === "custom") {
    injectCustomTheme(loadCustomTheme());
    root.dataset.palette = "custom";
  } else if (preference in PALETTES) {
    root.dataset.palette = preference;
  } else {
    delete root.dataset.palette;
  }
  saveSplashColors(resolved === "dark");
  getCurrentWindow()
    .setTheme(preference === "system" ? null : resolved)
    .catch((error: unknown) => console.error("Failed to set window theme", error));
  return resolved;
}

/**
 * Shows the default light theme until the returned function is called, without
 * changing the preference or the native window. The editor's own scheme is an
 * attribute React only writes when the theme changes, so it is swapped here too.
 */
export function showDefaultLight(): () => void {
  const root = document.documentElement;
  const { theme, palette } = root.dataset;
  const editors = document.querySelectorAll<HTMLElement>('[data-color-scheme="dark"]');
  root.dataset.theme = "light";
  delete root.dataset.palette;
  for (const editor of editors) editor.dataset.colorScheme = "light";
  return () => {
    root.dataset.theme = theme;
    if (palette !== undefined) root.dataset.palette = palette;
    for (const editor of editors) editor.dataset.colorScheme = "dark";
  };
}

/**
 * The app's theme preference and custom theme, persisted locally, and what is
 * shown: the open workspace's own theme (`workspaceTheme`) if it has one,
 * else the app's. `resolved` is the scheme the shown theme builds on.
 *
 * `workspaceTheme` is undefined until the workspaces load: until then the
 * theme applied at startup stays, so it does not flash the app's.
 */
export function useTheme(workspaceTheme: ThemePreference | null | undefined) {
  const [preference, setPreference] = useState(loadThemePreference);
  const [custom, setCustom] = useState(loadCustomTheme);
  const [startup] = useState(loadShownTheme);
  const shown = workspaceTheme === undefined ? startup : (workspaceTheme ?? preference);
  const [resolved, setResolved] = useState(() => resolveTheme(shown));

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, preference);
  }, [preference]);

  useEffect(() => {
    localStorage.setItem(SHOWN_KEY, shown);
    setResolved(applyTheme(shown));
    if (shown !== "system") return;
    const handleChange = () => setResolved(applyTheme("system"));
    darkQuery.addEventListener("change", handleChange);
    return () => darkQuery.removeEventListener("change", handleChange);
  }, [shown, custom]);

  const setCustomTheme = (theme: CustomTheme) => {
    // Saved first: applyTheme reads the custom theme from storage.
    saveCustomTheme(theme);
    setCustom(theme);
  };

  return { preference, setPreference, shown, resolved, custom, setCustomTheme };
}
