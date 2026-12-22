import { codeBlockOptions } from "@blocknote/code-block";

import { t } from "../i18n";
import { CHECK_ICON, CHEVRON_DOWN_ICON } from "./codeBlockIcons";

export interface Language {
  id: string;
  name: string;
  aliases?: string[];
}

/** The languages code can have. */
export const codeLanguages: Language[] = Object.entries(codeBlockOptions.supportedLanguages).map(
  ([id, language]) => ({ id, ...language }),
);

const VIEWPORT_MARGIN = 8;
const MENU_GAP = 4;

/**
 * The code block's language picker, in its top left corner: a button with
 * the language's name that opens a menu like the app's others, with a search
 * field (there are dozens of languages). It replaces BlockNote's native
 * <select>, whose list the system draws and which does not match the app.
 *
 * The menu lives in <body>, outside the editor, so ProseMirror never sees its
 * clicks and keys, and no scrolling container clips it.
 */
export function createLanguagePicker(options: {
  languages: Language[];
  current: string;
  editable: boolean;
  onPick: (id: string) => void;
  /** After a pick or Esc, to put the focus back in the editor. */
  onDone: () => void;
}): { dom: HTMLButtonElement; destroy: () => void } {
  const { languages, current, editable, onPick, onDone } = options;
  const currentName = languages.find((language) => language.id === current)?.name ?? current;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-language-button";
  button.disabled = !editable;
  button.setAttribute("aria-haspopup", "listbox");
  button.innerHTML = `<span>${escapeHtml(currentName)}</span>${editable ? CHEVRON_DOWN_ICON : ""}`;
  button.title = editable ? t("codeLanguage") : "";

  let menu: Menu | null = null;
  const close = () => {
    menu?.destroy();
    menu = null;
    button.classList.remove("open");
  };

  // Keep the caret where it is in the editor.
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    if (menu) {
      close();
      return;
    }
    button.classList.add("open");
    menu = openMenu(
      button,
      languages,
      current,
      (id) => {
        close();
        if (id !== current) onPick(id);
        onDone();
      },
      close,
      () => {
        close();
        onDone();
      },
    );
  });

  return { dom: button, destroy: close };
}

interface Menu {
  destroy: () => void;
}

function openMenu(
  anchor: HTMLElement,
  languages: Language[],
  current: string,
  pick: (id: string) => void,
  close: () => void,
  dismiss: () => void,
): Menu {
  const root = document.createElement("div");
  root.className = "menu context-menu code-language-menu";

  const search = document.createElement("input");
  search.type = "text";
  search.className = "code-language-search";
  search.placeholder = t("searchLanguage");
  search.spellcheck = false;
  search.setAttribute("aria-label", t("searchLanguage"));

  const list = document.createElement("div");
  list.className = "code-language-list";
  list.setAttribute("role", "listbox");

  root.append(search, list);
  document.body.appendChild(root);

  let shown: Language[] = [];
  let active = 0;

  const highlight = (index: number, reveal: boolean) => {
    active = index;
    list.querySelectorAll("button").forEach((item, i) => {
      item.classList.toggle("active", i === index);
      if (i === index && reveal) item.scrollIntoView({ block: "nearest" });
    });
  };

  const render = () => {
    const query = search.value.trim().toLowerCase();
    shown = query
      ? languages.filter(
          (language) =>
            language.name.toLowerCase().includes(query) ||
            language.id.toLowerCase().includes(query) ||
            language.aliases?.some((alias) => alias.toLowerCase().startsWith(query)),
        )
      : languages;
    list.replaceChildren();
    if (shown.length === 0) {
      const empty = document.createElement("div");
      empty.className = "code-language-empty";
      empty.textContent = t("noLanguageFound");
      list.appendChild(empty);
      return;
    }
    shown.forEach((language, index) => {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(language.id === current));
      item.innerHTML =
        `<span class="menu-item-text">${escapeHtml(language.name)}</span>` +
        (language.id === current ? `<span class="menu-item-check">${CHECK_ICON}</span>` : "");
      item.addEventListener("mousemove", () => {
        if (active !== index) highlight(index, false);
      });
      item.addEventListener("click", () => pick(language.id));
      list.appendChild(item);
    });
    // Start on the current language, or on the first match while searching.
    const start = query ? 0 : Math.max(0, shown.findIndex((language) => language.id === current));
    highlight(start, true);
  };

  const place = () => {
    const box = anchor.getBoundingClientRect();
    const { width, height } = root.getBoundingClientRect();
    const below = box.bottom + MENU_GAP;
    const top =
      below + height <= window.innerHeight - VIEWPORT_MARGIN
        ? below
        : Math.max(VIEWPORT_MARGIN, box.top - MENU_GAP - height);
    root.style.top = `${top}px`;
    root.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(box.left, window.innerWidth - width - VIEWPORT_MARGIN))}px`;
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (shown.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      highlight((active + step + shown.length) % shown.length, true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const language = shown[active];
      if (language) pick(language.id);
    } else if (event.key === "Escape") {
      // Not the editor's Esc, which would select the block.
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === "Tab") {
      event.preventDefault();
    }
  };
  const handlePointerDown = (event: MouseEvent) => {
    const target = event.target as Node;
    if (!root.contains(target) && !anchor.contains(target)) close();
  };
  // Scrolling the list itself is fine; scrolling the page would leave the
  // menu behind its button.
  const handleScroll = (event: Event) => {
    if (!root.contains(event.target as Node)) close();
  };

  search.addEventListener("input", render);
  search.addEventListener("keydown", handleKeyDown);
  document.addEventListener("mousedown", handlePointerDown, true);
  window.addEventListener("scroll", handleScroll, true);
  window.addEventListener("resize", close);

  render();
  place();
  search.focus({ preventScroll: true });

  return {
    destroy: () => {
      document.removeEventListener("mousedown", handlePointerDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", close);
      root.remove();
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
