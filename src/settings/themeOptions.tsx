import type { CSSProperties } from "react";

import type { CustomTheme } from "../customTheme";
import { t, type MessageKey } from "../i18n";
import type { ThemePreference } from "../theme";

/** Light, dark or following the system: the app's own colors. */
export const MODE_OPTIONS: { value: ThemePreference; label: MessageKey }[] = [
  { value: "light", label: "themeLight" },
  { value: "dark", label: "themeDark" },
  { value: "system", label: "themeSystem" },
];

/** Ready-made palettes, each built on the light or dark scheme. */
export const PALETTE_OPTIONS: { value: ThemePreference; label: MessageKey }[] = [
  { value: "dracula", label: "themeDracula" },
  { value: "nord", label: "themeNord" },
  { value: "gruvbox", label: "themeGruvbox" },
  { value: "tokyo-night", label: "themeTokyoNight" },
  { value: "catppuccin-mocha", label: "themeCatppuccinMocha" },
  { value: "rose-pine", label: "themeRosePine" },
  { value: "sakura-night", label: "themeSakuraNight" },
  { value: "solarized", label: "themeSolarized" },
  { value: "catppuccin-latte", label: "themeCatppuccinLatte" },
  { value: "rose-pine-dawn", label: "themeRosePineDawn" },
  { value: "sakura", label: "themeSakura" },
];

/** A theme's name, as the settings list it. */
export function themeName(theme: ThemePreference): string {
  if (theme === "custom") return t("themeCustom");
  const option = [...MODE_OPTIONS, ...PALETTE_OPTIONS].find((o) => o.value === theme);
  return option ? t(option.label) : theme;
}

/** The preview card of the custom theme, in its current colors. */
export function customPreviewStyle(theme: CustomTheme): CSSProperties {
  return {
    background: theme.sidebar,
    "--preview-window": theme.background,
    "--preview-sidebar": theme.sidebar,
    "--preview-line": theme.accent,
  } as CSSProperties;
}

/** A small picture of a theme's window: sidebar, page and a few lines. */
export function ThemeSwatch({ theme, style }: { theme: string; style?: CSSProperties }) {
  return (
    <span className={`theme-preview theme-preview-${theme}`} style={style} aria-hidden="true">
      <span className="theme-preview-window">
        <span className="theme-preview-sidebar" />
        <span className="theme-preview-lines">
          <span />
          <span />
          <span />
        </span>
      </span>
    </span>
  );
}
