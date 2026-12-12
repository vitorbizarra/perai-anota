// The webview (WebView2 on Windows) answers browser shortcuts by itself. Of
// those that fit a desktop app, only these are turned off:
// - Ctrl+P (Cmd+P) would print the whole window, sidebar included. Pages are
//   printed from the page menu, which prepares them first (see print.ts).
// - Ctrl+Shift+R reloads skipping the cache, which only matters in
//   development, where the interface comes from the dev server. Ctrl+R still
//   reloads everywhere.
// - Ctrl+F (Cmd+F) would open the webview's find, which also searches the
//   sidebar and menus. An open page has its own (see editor/FindBar.tsx).

function isBlocked(event: KeyboardEvent): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  const key = event.key.toLowerCase();
  if (key === "p" || (key === "f" && !event.shiftKey)) return true;
  return key === "r" && event.shiftKey && !import.meta.env.DEV;
}

/** Call once at startup. */
export function setupShortcuts(): void {
  window.addEventListener(
    "keydown",
    (event) => {
      if (isBlocked(event)) event.preventDefault();
    },
    true,
  );
}
