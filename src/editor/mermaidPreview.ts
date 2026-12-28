import { t } from "../i18n";
import { CODE_ICON, DIAGRAM_ICON } from "./codeBlockIcons";

/**
 * A code block in the `mermaid` language shows its diagram in place of the
 * code, with a button to switch between the two. Mermaid is large, so it is
 * loaded the first time a diagram is drawn. The choice of view lasts while the
 * app is open, even when ProseMirror draws the block again.
 */

type View = "diagram" | "code";
const views = new Map<string, View>();

type Mermaid = (typeof import("mermaid"))["default"];
let loading: Promise<Mermaid> | null = null;
function loadMermaid(): Promise<Mermaid> {
  loading ??= import("mermaid").then(({ default: mermaid }) => mermaid);
  return loading;
}

let renderCount = 0;
// Mermaid keeps one configuration: diagrams are drawn one at a time, each with
// the theme it needs.
let queue: Promise<unknown> = Promise.resolve();

function isDark(): boolean {
  return document.documentElement.dataset.theme === "dark";
}

/** The diagram's SVG markup in dark or light colors, or throws Mermaid's error when the code is wrong. */
function renderDiagram(code: string, dark: boolean): Promise<string> {
  const run = async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      // Labels are text only: no HTML, scripts or clicks in diagrams.
      securityLevel: "strict",
      theme: dark ? "dark" : "default",
      fontFamily: "inherit",
    });
    const id = `mermaid-diagram-${++renderCount}`;
    try {
      await mermaid.parse(code);
      const { svg } = await mermaid.render(id, code);
      return svg;
    } finally {
      // Mermaid can leave its scratch element in <body> when drawing fails.
      document.getElementById(`d${id}`)?.remove();
      document.getElementById(id)?.remove();
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

/** Adds the light copy of each diagram on the page, for printing. */
const printCopies = new Set<() => Promise<void>>();

/**
 * Gives the diagrams drawn for a dark theme a light copy that only shows in
 * print (see App.css), without touching what is on screen. Resolves once they
 * are ready, with a function that removes them.
 */
export async function addLightDiagramsForPrint(): Promise<() => void> {
  if (isDark()) await Promise.all([...printCopies].map((add) => add()));
  return () => document.querySelectorAll(".mermaid-print").forEach((copy) => copy.remove());
}

const RENDER_DELAY_MS = 300;

export interface MermaidPreview {
  /** The diagram, shown after the code. */
  dom: HTMLDivElement;
  /** The button that switches between diagram and code, for the block's controls. */
  toggle: HTMLButtonElement;
  /** Draws the diagram again, for when the code may have changed. */
  refresh: () => void;
  destroy: () => void;
}

export function createMermaidPreview(options: {
  blockId: string;
  /** The block's code element, hidden while the diagram shows. */
  code: HTMLElement;
  getCode: () => string;
  editable: boolean;
  /** After switching to the code, to put the caret in it. */
  onShowCode: () => void;
  /** Before hiding the code, to take the caret out of it. */
  onHideCode: () => void;
}): MermaidPreview {
  const { blockId, code, getCode, editable, onShowCode, onHideCode } = options;

  const dom = document.createElement("div");
  dom.className = "mermaid-preview";
  dom.contentEditable = "false";

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "code-view-button";
  toggle.addEventListener("mousedown", (event) => event.preventDefault());

  let destroyed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let drawn: string | null = null;
  let drawnDark = isDark();

  const draw = async () => {
    const source = getCode();
    const dark = isDark();
    if (source === drawn && dark === drawnDark) return;
    drawn = source;
    drawnDark = dark;
    if (source.trim() === "") {
      dom.innerHTML = "";
      dom.append(message("mermaid-empty", t("mermaidEmpty")));
      return;
    }
    dom.classList.add("is-loading");
    try {
      const svg = await renderDiagram(source, dark);
      if (destroyed || drawn !== source) return;
      dom.innerHTML = svg;
    } catch (error) {
      if (destroyed || drawn !== source) return;
      dom.innerHTML = "";
      const text = error instanceof Error ? error.message : String(error);
      const box = message("mermaid-error", t("mermaidError"));
      const details = document.createElement("pre");
      details.textContent = text;
      box.append(details);
      dom.append(box);
    } finally {
      dom.classList.remove("is-loading");
    }
  };

  const addPrintCopy = async () => {
    const source = getCode();
    if (views.get(blockId) !== "diagram" || source.trim() === "") return;
    try {
      const svg = await renderDiagram(source, false);
      if (destroyed) return;
      dom.querySelector(".mermaid-print")?.remove();
      const copy = document.createElement("div");
      copy.className = "mermaid-print";
      copy.innerHTML = svg;
      dom.append(copy);
    } catch {
      // Wrong code has no diagram: its error message is printed as it is.
    }
  };
  printCopies.add(addPrintCopy);

  const show = (view: View) => {
    views.set(blockId, view);
    const diagram = view === "diagram";
    code.style.display = diagram ? "none" : "";
    dom.style.display = diagram ? "" : "none";
    const label = diagram ? t("mermaidShowCode") : t("mermaidShowDiagram");
    toggle.innerHTML = `${diagram ? CODE_ICON : DIAGRAM_ICON}<span>${label}</span>`;
    toggle.title = label;
    if (diagram) void draw();
  };

  toggle.addEventListener("click", () => {
    const next = views.get(blockId) === "diagram" ? "code" : "diagram";
    if (next === "diagram") onHideCode();
    show(next);
    if (next === "code" && editable) onShowCode();
  });
  // A double click on the diagram opens its code, to change it.
  dom.addEventListener("dblclick", () => {
    if (!editable) return;
    show("code");
    onShowCode();
  });

  // A theme change redraws the diagram in the new colors.
  const themeWatcher = new MutationObserver(() => {
    if (views.get(blockId) === "diagram") void draw();
  });
  themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // A new block, still empty, starts with its code.
  show(views.get(blockId) ?? (getCode().trim() === "" ? "code" : "diagram"));

  return {
    dom,
    toggle,
    refresh: () => {
      if (views.get(blockId) !== "diagram") return;
      clearTimeout(timer);
      timer = setTimeout(() => void draw(), RENDER_DELAY_MS);
    },
    destroy: () => {
      destroyed = true;
      printCopies.delete(addPrintCopy);
      clearTimeout(timer);
      themeWatcher.disconnect();
    },
  };
}

function message(className: string, text: string): HTMLDivElement {
  const box = document.createElement("div");
  box.className = className;
  const line = document.createElement("span");
  line.textContent = text;
  box.append(line);
  return box;
}
