// The user's own theme: a base scheme and four colors. Every other color the
// app uses (hover, borders, muted text...) is derived from them.

export type CustomBase = "light" | "dark";

export interface CustomTheme {
  base: CustomBase;
  background: string;
  sidebar: string;
  text: string;
  accent: string;
}

/** The colors a custom theme starts from, for each base. */
export const CUSTOM_THEME_DEFAULTS: Record<CustomBase, CustomTheme> = {
  light: { base: "light", background: "#ffffff", sidebar: "#f7f7f5", text: "#1f1f1f", accent: "#d6409f" },
  dark: { base: "dark", background: "#1f1f1f", sidebar: "#252525", text: "#e6e6e6", accent: "#ff8fb8" },
};

const STORAGE_KEY = "perai-anota.customTheme";
const STYLE_ID = "custom-theme";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function loadCustomTheme(): CustomTheme {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<CustomTheme> | null;
    const base: CustomBase = stored?.base === "dark" ? "dark" : "light";
    const theme = { ...CUSTOM_THEME_DEFAULTS[base] };
    for (const key of ["background", "sidebar", "text", "accent"] as const) {
      const value = stored?.[key];
      if (typeof value === "string" && HEX_COLOR.test(value)) theme[key] = value;
    }
    return theme;
  } catch {
    return { ...CUSTOM_THEME_DEFAULTS.light };
  }
}

export function saveCustomTheme(theme: CustomTheme): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
}

// --- Color math -------------------------------------------------------------

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

/** `amount` of `color` over `base` (0 gives `base`, 1 gives `color`). */
function mix(color: string, base: string, amount: number): string {
  const a = toRgb(color);
  const b = toRgb(base);
  return toHex([0, 1, 2].map((i) => b[i] + (a[i] - b[i]) * amount) as Rgb);
}

function alpha(color: string, opacity: number): string {
  return `rgba(${toRgb(color).join(", ")}, ${opacity})`;
}

/** WCAG relative luminance. */
function luminance(color: string): number {
  const [r, g, b] = toRgb(color).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// --- Applying it ------------------------------------------------------------

/** The CSS variables of a custom theme, like the palettes in App.css. */
export function customThemeVariables(theme: CustomTheme): Record<string, string> {
  const { background, sidebar, text, accent } = theme;
  return {
    "--bg": background,
    "--bg-sidebar": sidebar,
    "--bg-hover": mix(text, background, 0.07),
    "--bg-selected": mix(text, background, 0.12),
    "--text": text,
    "--text-muted": mix(text, background, 0.6),
    "--border": mix(text, background, 0.11),
    "--accent": accent,
    "--accent-soft": alpha(accent, 0.18),
    // Text on accent buttons: whichever of dark and white reads better.
    "--accent-contrast": contrast(accent, "#1f1f1f") > contrast(accent, "#ffffff") ? "#1f1f1f" : "#ffffff",
  };
}

/**
 * Puts the custom theme's variables in the page. They only apply while the
 * custom theme is chosen (`data-palette="custom"`) and on screen, since
 * printing always uses the light colors.
 */
export function injectCustomTheme(theme: CustomTheme): void {
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  const declarations = Object.entries(customThemeVariables(theme))
    .map(([name, value]) => `    ${name}: ${value};`)
    .join("\n");
  style.textContent = `@media screen {\n  :root[data-palette="custom"] {\n${declarations}\n  }\n}\n`;
}
