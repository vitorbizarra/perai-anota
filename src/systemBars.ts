/**
 * Android's status and navigation bars, painted in the page's background
 * with icons that read on it (MainActivity.kt), so they follow the app's
 * theme even where it differs from the device's. Elsewhere it does nothing.
 */

declare global {
  interface Window {
    PeraiAnotaSystemBars?: { paint(color: string, light: boolean): void };
  }
}

export function paintSystemBars(): void {
  const bars = window.PeraiAnotaSystemBars;
  if (!bars) return;
  const channels = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number);
  if (!channels || channels.length < 3) return;
  const [r, g, b] = channels;
  const hex = `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  bars.paint(hex, 0.2126 * r + 0.7152 * g + 0.0722 * b > 140);
}
