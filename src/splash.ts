// The loading screen drawn by index.html and public/splash.js before the app's
// code loads, so opening the app shows the pear instead of a blank window.

const COLORS_KEY = "perai-anota.splashColors";

/** Saves the colors of the theme just applied, for the next launch's loading screen. */
export function saveSplashColors(dark: boolean): void {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(name).trim();
  const colors = {
    bg: color("--bg"),
    text: color("--text"),
    muted: color("--text-muted"),
    accent: color("--accent"),
    dark,
  };
  if (colors.bg) localStorage.setItem(COLORS_KEY, JSON.stringify(colors));
}

let hidden = false;

/** Fades the loading screen out once the app has something to show. */
export function hideSplash(): void {
  if (hidden) return;
  hidden = true;
  const splash = document.getElementById("splash");
  if (!splash) return;
  // The window's background and scheme were set for the loading screen: the app's own take over.
  document.documentElement.style.removeProperty("background");
  document.documentElement.style.removeProperty("color-scheme");
  splash.classList.add("splash-hidden");
  const remove = () => splash.remove();
  splash.addEventListener("transitionend", remove, { once: true });
  // In case the transition never runs (reduced motion, a hidden window).
  window.setTimeout(remove, 400);
}
