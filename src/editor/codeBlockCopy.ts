import { t } from "../i18n";

const COPIED_FEEDBACK_MS = 2000;

// The same drawings as CopyIcon and CheckIcon (sidebar/icons.tsx), as markup:
// the code block is drawn outside React.
const icon = (paths: string, strokeWidth = 1.6) =>
  `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" ` +
  `stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `${paths}</svg>`;
const COPY_ICON = icon(
  '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/>' +
    '<path d="M10.5 5.5V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7"/>',
);
const CHECK_ICON = icon('<path d="M3.5 8.3l3 3 6-6.6"/>', 2);

/**
 * A button that copies a code block's text, shown in its top right corner on
 * hover. `getText` reads the text when clicked, so it is never stale.
 */
export function createCodeCopyButton(getText: () => string): {
  dom: HTMLButtonElement;
  destroy: () => void;
} {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-copy-button";
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (copied: boolean) => {
    button.innerHTML = copied ? `${CHECK_ICON}<span>${t("copied")}</span>` : COPY_ICON;
    button.classList.toggle("copied", copied);
    // Read here, not once, so a language change shows on the next hover.
    button.title = copied ? "" : t("copyCode");
    button.setAttribute("aria-label", copied ? t("copied") : t("copyCode"));
  };
  show(false);

  // Only touches the button if the language changed since it was drawn.
  const onPointerEnter = () => {
    if (timer === undefined && button.title !== t("copyCode")) show(false);
  };
  // Keep the caret and selection where they are in the editor.
  const onMouseDown = (event: MouseEvent) => event.preventDefault();
  const onClick = async () => {
    try {
      await navigator.clipboard.writeText(getText());
    } catch (error) {
      console.error("Failed to copy to clipboard", error);
      return;
    }
    show(true);
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      show(false);
    }, COPIED_FEEDBACK_MS);
  };

  button.addEventListener("pointerenter", onPointerEnter);
  button.addEventListener("mousedown", onMouseDown);
  button.addEventListener("click", () => void onClick());

  return {
    dom: button,
    destroy: () => clearTimeout(timer),
  };
}
