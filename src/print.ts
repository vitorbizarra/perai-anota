import { printPage } from "./api/app";

// On Windows the webview (WebView2, Chromium) prints a date, title, URL and
// page number in the page margins. It only draws them when the @page margin
// has room for them, so there the margin is set to zero and the page content
// gets the same space as padding, repeated on every printed sheet. WebKit
// (macOS, Linux) adds no such header, so it keeps a normal @page margin.
const ZERO_MARGIN_PLATFORM = /Windows/.test(navigator.userAgent);

/** Installs the platform-specific print rules. Call once at startup. */
export function setupPrinting(): void {
  if (!ZERO_MARGIN_PLATFORM) return;
  document.documentElement.dataset.printMargins = "padding";
  const style = document.createElement("style");
  style.textContent = "@media print { @page { margin: 0; } }";
  document.head.appendChild(style);
}

/**
 * Opens the system print dialog for the open page, where it can be saved as
 * PDF. `fileName` is suggested by the dialog as the PDF name.
 */
export async function printWithTitle(fileName: string): Promise<void> {
  // No caret or "type /" placeholder in the printed page.
  (document.activeElement as HTMLElement | null)?.blur?.();
  const previousTitle = document.title;
  document.title = fileName;
  const restoreTitle = () => {
    document.title = previousTitle;
    window.removeEventListener("afterprint", restoreTitle);
    window.removeEventListener("pointerdown", restoreTitle);
    window.removeEventListener("keydown", restoreTitle);
  };
  // Not every webview fires afterprint, so also restore on the next interaction.
  window.addEventListener("afterprint", restoreTitle);
  window.addEventListener("pointerdown", restoreTitle);
  window.addEventListener("keydown", restoreTitle);
  try {
    await printPage();
  } catch (error) {
    restoreTitle();
    throw error;
  }
}
