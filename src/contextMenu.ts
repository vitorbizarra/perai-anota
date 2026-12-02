// The webview's own right-click menu (Back, Refresh, Save as, Print…) belongs
// to a browser, not to this app. It is kept only where it helps: in text
// fields and the editor (cut, copy, paste, spelling) and over selected text
// (copy). The app's own menus, such as the page tree's, are unaffected.

function wantsNativeMenu(event: MouseEvent): boolean {
  // In development, Shift + right-click still reaches Inspect.
  if (import.meta.env.DEV && event.shiftKey) return true;
  const target = event.target;
  if (target instanceof HTMLElement && target.closest("input, textarea, [contenteditable='true']")) {
    return true;
  }
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString().trim() !== "";
}

export function setupContextMenu(): void {
  document.addEventListener("contextmenu", (event) => {
    if (!event.defaultPrevented && !wantsNativeMenu(event)) event.preventDefault();
  });
}
