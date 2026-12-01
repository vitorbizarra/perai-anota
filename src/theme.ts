import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "perai-anota.theme";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

export function loadThemePreference(): ThemePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference !== "system") return preference;
  return darkQuery.matches ? "dark" : "light";
}

/** Applies the theme to the page and the native window (title bar). */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  document.documentElement.dataset.theme = resolved;
  getCurrentWindow()
    .setTheme(preference === "system" ? null : preference)
    .catch((error: unknown) => console.error("Failed to set window theme", error));
  return resolved;
}

/** The user's theme preference, persisted locally, and the theme it resolves to. */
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
