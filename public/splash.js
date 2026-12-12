// Runs before the app's code loads: paints the loading screen in the colors of
// the theme shown last, which src/splash.ts saves whenever the theme changes.
// A plain file rather than an inline script, which the app's CSP refuses.
(function () {
  var colors = null;
  try {
    colors = JSON.parse(localStorage.getItem("perai-anota.splashColors") || "null");
  } catch (error) {
    colors = null;
  }
  if (!colors) {
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    colors = dark
      ? { bg: "#1f1f1f", text: "#e6e6e6", muted: "#9b9b9b", accent: "#a3d17f", dark: true }
      : { bg: "#ffffff", text: "#1f1f1f", muted: "#6b6b6b", accent: "#7aab55", dark: false };
  }
  var style = document.documentElement.style;
  style.setProperty("--splash-bg", colors.bg);
  style.setProperty("--splash-text", colors.text);
  style.setProperty("--splash-muted", colors.muted);
  style.setProperty("--splash-accent", colors.accent);
  style.colorScheme = colors.dark ? "dark" : "light";
  style.background = colors.bg;
})();
