import { t } from "../i18n";
import { CHECK_ICON, COPY_ICON } from "./codeBlockIcons";

const COPIED_FEEDBACK_MS = 2000;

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
