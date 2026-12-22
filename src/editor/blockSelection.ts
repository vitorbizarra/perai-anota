import { useEffect, type RefObject } from "react";
import type { Block, BlockNoteEditor } from "@blocknote/core";

import { extractPlainText } from "./plainText";

/**
 * Notion-style block selection on top of BlockNote:
 *
 * - drag from an empty spot (the margins, or between blocks) to draw a box that
 *   selects the blocks it touches, also inside lists and columns: boxing two
 *   items of a sublist selects just them;
 * - Esc selects the block holding the cursor, and Shift+click selects every
 *   block from there to the clicked one;
 * - Shift+↑/↓ grows or shrinks the selection, ↑/↓ move it, Enter goes back to
 *   editing, Delete/Backspace remove the blocks.
 *
 * Selected blocks are always siblings. The editor's own selection also spans
 * them, so copying, cutting and dragging them by the ⋮⋮ handle work as for a
 * text selection across blocks.
 */

type AnyEditor = BlockNoteEditor<any, any, any>;
type AnyBlock = Block<any, any, any>;

/** How far the pointer must move before a press becomes a selection box. */
const DRAG_THRESHOLD = 4;
/** Distance from the top or bottom edge where dragging scrolls the page. */
const AUTOSCROLL_EDGE = 48;
const AUTOSCROLL_STEP = 14;

/** Where a press must not start a selection box: text and app controls. */
const NO_BOX_START = [
  ".bn-block-content",
  ".bn-side-menu",
  ".bn-formatting-toolbar",
  ".bn-suggestion-menu",
  ".bn-table-handle",
  ".page-header",
  ".page-cover",
  ".page-title",
  ".page-toolbar",
  ".sidebar-expand",
  "button",
  "input",
  "textarea",
  "select",
  "a",
  "[role='menu']",
  "[role='dialog']",
].join(",");

interface Selected {
  ids: string[];
  /** The block the selection grows from, and the one at its moving end. */
  anchor: string;
  head: string;
}

function siblingsOf(editor: AnyEditor, id: string): AnyBlock[] {
  const parent = editor.getParentBlock(id);
  return parent ? parent.children : editor.document;
}

/** The ids of `id` and its ancestors, from the top level down. */
function pathOf(editor: AnyEditor, id: string): string[] {
  const path = [id];
  for (let parent = editor.getParentBlock(id); parent; parent = editor.getParentBlock(parent.id)) {
    path.unshift(parent.id);
  }
  return path;
}

/**
 * The sibling blocks from `a` to `b`, after lifting both to the level where
 * they share a parent (e.g. a list item and a paragraph after the list).
 */
function siblingRange(editor: AnyEditor, a: string, b: string): Selected | null {
  const pathA = pathOf(editor, a);
  const pathB = pathOf(editor, b);
  let depth = 0;
  while (depth < pathA.length - 1 && depth < pathB.length - 1 && pathA[depth] === pathB[depth]) depth++;
  // Equal paths up to the shorter one: one block holds the other.
  const anchor = pathA[Math.min(depth, pathA.length - 1)];
  const head = pathB[Math.min(depth, pathB.length - 1)];
  const siblings = siblingsOf(editor, anchor);
  const from = siblings.findIndex((block) => block.id === anchor);
  const to = siblings.findIndex((block) => block.id === head);
  if (from < 0 || to < 0) return null;
  const ids = siblings.slice(Math.min(from, to), Math.max(from, to) + 1).map((block) => block.id);
  return { ids, anchor, head };
}

/**
 * A block's element, children included. Columns are not `.bn-block-outer`:
 * BlockNote draws a set of columns and each column as plain layout boxes.
 */
function blockElement(root: HTMLElement, id: string): HTMLElement | null {
  const key = CSS.escape(id);
  return root.querySelector<HTMLElement>(
    `.bn-block-outer[data-id="${key}"], .bn-block-column-list[data-id="${key}"], .bn-block-column[data-id="${key}"]`,
  );
}

/** The block's own content, without its children; none for columns. */
function ownContentElement(element: HTMLElement): HTMLElement | null {
  return element.querySelector<HTMLElement>(":scope > .bn-block > .bn-block-content");
}

/** Rectangle of an element in the scroll container's content coordinates. */
function contentRect(container: HTMLElement, element: Element) {
  const box = container.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left - box.left + container.scrollLeft,
    top: rect.top - box.top + container.scrollTop,
    width: rect.width,
    height: rect.height,
  };
}

const SELECT_BLOCK_EVENT = "perai-anota:select-block";

/** Selects a block as Esc would, from outside the hook (e.g. the ⋮⋮ menu). */
export function requestBlockSelection(editor: AnyEditor, id: string): void {
  editor.domElement?.dispatchEvent(new CustomEvent(SELECT_BLOCK_EVENT, { detail: id, bubbles: true }));
}

export function useBlockSelection(editor: AnyEditor, rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    // The element that scrolls the page: highlights and the box live in it.
    const container = root?.closest<HTMLElement>(".content");
    if (!root || !container) return;

    let selected: Selected | null = null;
    /** The editor selection set for the blocks, to tell it apart from the user's. */
    let editorRange: { from: number; to: number } | null = null;
    /** True while this code changes the editor selection itself. */
    let applying = false;
    const highlights = new Map<string, HTMLElement>();

    const drawHighlights = () => {
      const ids = new Set(selected?.ids ?? []);
      for (const [id, element] of highlights) {
        if (!ids.has(id)) {
          element.remove();
          highlights.delete(id);
        }
      }
      for (const id of ids) {
        const block = blockElement(root, id);
        if (!block) continue;
        let element = highlights.get(id);
        if (!element) {
          element = document.createElement("div");
          element.className = "block-selection-highlight";
          container.appendChild(element);
          highlights.set(id, element);
        }
        const rect = contentRect(container, block);
        Object.assign(element.style, {
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        });
      }
      root.classList.toggle("has-block-selection", ids.size > 0);
    };

    const clear = () => {
      if (!selected) return;
      selected = null;
      editorRange = null;
      drawHighlights();
    };

    const select = (next: Selected | null, reveal = false) => {
      if (!next || next.ids.length === 0) {
        clear();
        return;
      }
      selected = next;
      // Let the editor's selection span the blocks too, for copy, cut and drag.
      // Blocks without text (e.g. images) may refuse it; the rest still works.
      editorRange = null;
      applying = true;
      try {
        if (!editor.isFocused()) editor.prosemirrorView.dom.focus({ preventScroll: true });
        editor.setSelection(next.ids[0], next.ids[next.ids.length - 1]);
        const { from, to } = editor.prosemirrorState.selection;
        editorRange = { from, to };
      } catch {
        // Keep only the block highlight.
      } finally {
        applying = false;
      }
      drawHighlights();
      if (reveal) blockElement(root, next.head)?.scrollIntoView({ block: "nearest" });
    };

    // --- Selection box ---------------------------------------------------------

    let press: { x: number; y: number } | null = null;
    let box: HTMLElement | null = null;
    let lastPointer = { x: 0, y: 0 };
    let autoscroll = 0;

    /**
     * The blocks the box touches, at the deepest level where they are still
     * siblings: boxing two items of a sublist selects just them, not the list
     * item above, and boxing blocks in one column selects just those. A block
     * whose own content the box touches is taken whole, with its children.
     */
    const blocksInBox = (left: number, top: number, right: number, bottom: number) => {
      const touches = (element: Element) => {
        const rect = contentRect(container, element);
        return rect.top < bottom && rect.top + rect.height > top && rect.left < right && rect.left + rect.width > left;
      };
      const within = (blocks: AnyBlock[]): string[] => {
        const touched = blocks.filter((block) => {
          const element = blockElement(root, block.id);
          return element !== null && touches(element);
        });
        if (touched.length !== 1) return touched.map((block) => block.id);
        const [block] = touched;
        if (block.children.length === 0) return [block.id];
        const own = ownContentElement(blockElement(root, block.id)!);
        if (own && touches(own)) return [block.id];
        const inner = within(block.children);
        // A column alone is no block to work with: take the whole set of
        // columns when the box reaches across them, or misses their blocks.
        if (inner.length === 0 || block.type === "columnList" && inner.some((id) => editor.getBlock(id)?.type === "column")) {
          return [block.id];
        }
        return inner;
      };
      return within(editor.document);
    };

    const updateBox = () => {
      if (!press || !box) return;
      const bounds = container.getBoundingClientRect();
      const x = lastPointer.x - bounds.left + container.scrollLeft;
      const y = lastPointer.y - bounds.top + container.scrollTop;
      const left = Math.min(press.x, x);
      const top = Math.min(press.y, y);
      const right = Math.max(press.x, x);
      const bottom = Math.max(press.y, y);
      Object.assign(box.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${bottom - top}px`,
      });
      const ids = blocksInBox(left, top, right, bottom);
      if (ids.length === 0) {
        clear();
      } else {
        selected = { ids, anchor: ids[0], head: ids[ids.length - 1] };
        drawHighlights();
      }
    };

    const stepAutoscroll = () => {
      autoscroll = 0;
      if (!press || !box) return;
      const bounds = container.getBoundingClientRect();
      let delta = 0;
      if (lastPointer.y < bounds.top + AUTOSCROLL_EDGE) delta = -AUTOSCROLL_STEP;
      else if (lastPointer.y > bounds.bottom - AUTOSCROLL_EDGE) delta = AUTOSCROLL_STEP;
      if (delta === 0) return;
      container.scrollTop += delta;
      updateBox();
      autoscroll = requestAnimationFrame(stepAutoscroll);
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!press) return;
      lastPointer = { x: event.clientX, y: event.clientY };
      if (!box) {
        const bounds = container.getBoundingClientRect();
        const dx = event.clientX - (press.x - container.scrollLeft + bounds.left);
        const dy = event.clientY - (press.y - container.scrollTop + bounds.top);
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        box = document.createElement("div");
        box.className = "block-selection-box";
        container.appendChild(box);
        document.body.classList.add("is-selecting-blocks");
        window.getSelection()?.removeAllRanges();
      }
      updateBox();
      if (!autoscroll) autoscroll = requestAnimationFrame(stepAutoscroll);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      cancelAnimationFrame(autoscroll);
      autoscroll = 0;
      const drew = box !== null;
      const clickedAt = press;
      box?.remove();
      box = null;
      press = null;
      document.body.classList.remove("is-selecting-blocks");
      // Apply the boxed blocks to the editor selection once, at the end.
      if (drew && selected) select(selected);
      else if (!drew && clickedAt) placeCursorNear(clickedAt.x, clickedAt.y);
    };

    /**
     * A plain click on an empty spot: put the cursor in the nearest block, at
     * its start when clicking left of it and at its end otherwise.
     */
    const placeCursorNear = (x: number, y: number) => {
      // Below the last block, as in Notion: write on a new empty line there,
      // reusing the last block when it already is one.
      const last = editor.document[editor.document.length - 1];
      const lastElement = last && blockElement(root, last.id);
      if (last && lastElement) {
        const rect = contentRect(container, lastElement);
        if (y > rect.top + rect.height) {
          const isEmptyLine =
            last.type === "paragraph" &&
            last.children.length === 0 &&
            Array.isArray(last.content) &&
            last.content.length === 0;
          const target = isEmptyLine ? last : editor.insertBlocks([{ type: "paragraph" }], last, "after")[0];
          editor.setTextCursorPosition(target.id, "start");
          editor.focus();
          return;
        }
      }
      let nearest: { id: string; distance: number; before: boolean } | null = null;
      for (const block of editor.document) {
        const element = blockElement(root, block.id);
        if (!element) continue;
        const rect = contentRect(container, element);
        const distance = y < rect.top ? rect.top - y : y > rect.top + rect.height ? y - rect.top - rect.height : 0;
        if (!nearest || distance < nearest.distance) {
          nearest = { id: block.id, distance, before: x < rect.left };
        }
      }
      if (!nearest) return;
      try {
        editor.setTextCursorPosition(nearest.id, nearest.before ? "start" : "end");
      } catch {
        // A block without text, such as an image.
      }
      editor.focus();
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;

      // Shift+click on a block: select from the selection or cursor to it.
      if (event.shiftKey && root.contains(target)) {
        const clicked = target.closest<HTMLElement>(".bn-block-outer")?.dataset.id;
        const from = selected?.anchor ?? (editor.isFocused() ? editor.getTextCursorPosition().block.id : null);
        if (clicked && from && clicked !== from) {
          event.preventDefault();
          select(siblingRange(editor, from, clicked));
          return;
        }
      }

      if (!container.contains(target) || target.closest(NO_BOX_START)) {
        // The ⋮⋮ handle and its menu act on the selection: keep it.
        if (!target.closest(".bn-side-menu, .bn-menu-dropdown")) clear();
        return;
      }
      // An empty spot: a drag draws a selection box, a click places the cursor.
      // Prevented, so the editor (ProseMirror ignores prevented events) does
      // not start a text selection; menus listening for outside clicks still run.
      event.preventDefault();
      clear();
      const bounds = container.getBoundingClientRect();
      press = {
        x: event.clientX - bounds.left + container.scrollLeft,
        y: event.clientY - bounds.top + container.scrollTop,
      };
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    };

    // --- Keyboard --------------------------------------------------------------

    const moveHead = (step: -1 | 1, extend: boolean) => {
      if (!selected) return;
      const siblings = siblingsOf(editor, selected.head);
      const index = siblings.findIndex((block) => block.id === selected!.head);
      const next = siblings[index + step];
      if (!next) return;
      if (extend) select(siblingRange(editor, selected.anchor, next.id), true);
      else select({ ids: [next.id], anchor: next.id, head: next.id }, true);
    };

    const handleSelectionKeys = (event: KeyboardEvent) => {
      if (!selected) return;
      // While a menu (e.g. the ⋮⋮ one) has the focus, its keys are its own.
      if ((document.activeElement as HTMLElement | null)?.closest("[role='menu']")) return;
      const mod = event.ctrlKey || event.metaKey;
      const stop = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      switch (event.key) {
        case "Escape":
          stop();
          clear();
          return;
        case "Backspace":
        case "Delete": {
          stop();
          const ids = selected.ids;
          clear();
          editor.removeBlocks(ids);
          return;
        }
        case "ArrowUp":
        case "ArrowDown":
          stop();
          moveHead(event.key === "ArrowUp" ? -1 : 1, event.shiftKey);
          return;
        case "Enter": {
          stop();
          const last = selected.ids[selected.ids.length - 1];
          clear();
          try {
            editor.setTextCursorPosition(last, "end");
          } catch {
            // A block without text: leave the cursor where it is.
          }
          editor.focus();
          return;
        }
      }
      // Copy and cut arrive as clipboard events: the editor handles them when its
      // selection holds the same blocks, and handleClipboard when it does not.
      if (mod && ["c", "x"].includes(event.key.toLowerCase())) return;
      if (mod && event.key.toLowerCase() === "a") {
        clear();
        return;
      }
      // Anything that would type over the blocks only ends the selection.
      if (event.key.length === 1 && !mod) {
        stop();
        clear();
      }
    };

    // BlockNote refuses a selection that starts and ends in the same block, and
    // one at blocks without text: the selected blocks are copied from here then.
    const handleClipboard = (event: ClipboardEvent) => {
      if (!selected || editorRange || !event.clipboardData) return;
      if (!root.contains(document.activeElement)) return;
      const blocks = selected.ids.map((id) => editor.getBlock(id)).filter((block) => block !== undefined);
      if (blocks.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.clipboardData.setData("blocknote/html", editor.blocksToFullHTML(blocks));
      event.clipboardData.setData("text/html", editor.blocksToHTMLLossy(blocks));
      event.clipboardData.setData("text/plain", extractPlainText(blocks));
      if (event.type === "cut") {
        clear();
        editor.removeBlocks(blocks);
      }
    };

    // Esc in the editor selects the block holding the cursor, unless something
    // in the editor (e.g. the slash menu) used it already. BlockNote's own use
    // of a spare Esc is to blur the editor, which select() undoes: that one is
    // told apart by the focus, which menus leave where it was.
    let escapeFromEditor = false;
    const noteEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") escapeFromEditor = !selected && editor.isFocused();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !escapeFromEditor || selected) return;
      if (event.defaultPrevented && editor.isFocused()) return;
      const id = editor.getTextCursorPosition().block.id;
      event.preventDefault();
      select({ ids: [id], anchor: id, head: id });
    };

    // --- Keeping in sync with the editor ----------------------------------------

    const stopSelectionSync = editor.onSelectionChange(() => {
      if (!selected || box || applying) return;
      const { from, to } = editor.prosemirrorState.selection;
      // The user clicked or moved the cursor: the block selection ends.
      if (!editorRange || from !== editorRange.from || to !== editorRange.to) clear();
    });
    const stopChangeSync = editor.onChange(() => {
      if (selected && !box) clear();
    });
    const handleResize = () => drawHighlights();

    // Opening a block's ⋮⋮ menu selects that block, unless it is already part
    // of the selection, whose blocks the menu then acts on.
    const handleSelectRequest = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (selected?.ids.includes(id)) return;
      select({ ids: [id], anchor: id, head: id });
    };
    root.addEventListener(SELECT_BLOCK_EVENT, handleSelectRequest);

    document.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("keydown", noteEscape, true);
    window.addEventListener("keydown", handleSelectionKeys, true);
    window.addEventListener("keydown", handleEscape);
    document.addEventListener("copy", handleClipboard, true);
    document.addEventListener("cut", handleClipboard, true);
    window.addEventListener("resize", handleResize);
    return () => {
      root.removeEventListener(SELECT_BLOCK_EVENT, handleSelectRequest);
      document.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("keydown", noteEscape, true);
      window.removeEventListener("keydown", handleSelectionKeys, true);
      window.removeEventListener("keydown", handleEscape);
      document.removeEventListener("copy", handleClipboard, true);
      document.removeEventListener("cut", handleClipboard, true);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      cancelAnimationFrame(autoscroll);
      stopSelectionSync();
      stopChangeSync();
      box?.remove();
      for (const element of highlights.values()) element.remove();
      document.body.classList.remove("is-selecting-blocks");
    };
  }, [editor, rootRef]);
}
