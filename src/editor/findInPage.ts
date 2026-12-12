// Find and replace inside the open page. Matches are looked up in the
// ProseMirror document, shown with the CSS Custom Highlight API (so the
// document is never touched just to show them) and replaced in one
// transaction, which undo reverts in one step.

import type { BlockNoteEditor } from "@blocknote/core";

type EditorView = BlockNoteEditor["prosemirrorView"];
type ProseMirrorNode = EditorView["state"]["doc"];

export interface Match {
  from: number;
  to: number;
}

/** Stands for inline nodes without text, like page links, so no match spans them. */
const OBJECT = "￼";

/**
 * Lowercases a character and drops its accents, keeping one character for one
 * so positions in the folded text are positions in the original. "Café"
 * finds "cafe" and the other way around.
 */
function foldChar(char: string): string {
  return char.toLowerCase().normalize("NFD")[0] ?? char;
}

export function fold(text: string): string {
  let folded = "";
  for (let i = 0; i < text.length; i++) folded += foldChar(text[i]);
  return folded;
}

/** Every match of `query` in the document's text blocks, in document order. */
export function findMatches(doc: ProseMirrorNode, query: string): Match[] {
  const needle = fold(query);
  if (!needle) return [];
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's text, and the document position of each of its characters.
    let text = "";
    const positions: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        const value = child.text ?? "";
        for (let i = 0; i < value.length; i++) positions.push(start + i);
        text += value;
      } else {
        positions.push(start);
        text += OBJECT;
      }
    });
    const haystack = fold(text);
    for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) {
      matches.push({ from: positions[i], to: positions[i + needle.length - 1] + 1 });
    }
    return false;
  });
  return matches;
}

/** The match to start from: the first one at or after `pos`. */
export function matchAtOrAfter(matches: Match[], pos: number): number {
  const index = matches.findIndex((match) => match.from >= pos);
  return index === -1 ? 0 : index;
}

function domRange(view: EditorView, match: Match): Range | null {
  try {
    const start = view.domAtPos(match.from);
    const end = view.domAtPos(match.to);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  } catch {
    return null;
  }
}

const MATCH_HIGHLIGHT = "find-match";
const CURRENT_HIGHLIGHT = "find-current";

/** Shows the matches, the current one apart, and scrolls to it. */
export function showMatches(view: EditorView, matches: Match[], current: number, scroll: boolean): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  const others: Range[] = [];
  let currentRange: Range | null = null;
  matches.forEach((match, index) => {
    const range = domRange(view, match);
    if (!range) return;
    if (index === current) currentRange = range;
    else others.push(range);
  });
  CSS.highlights.set(MATCH_HIGHLIGHT, new Highlight(...others));
  if (currentRange) {
    CSS.highlights.set(CURRENT_HIGHLIGHT, new Highlight(currentRange));
    if (scroll) scrollToRange(currentRange);
  } else {
    CSS.highlights.delete(CURRENT_HIGHLIGHT);
  }
}

export function clearMatches(): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  CSS.highlights.delete(MATCH_HIGHLIGHT);
  CSS.highlights.delete(CURRENT_HIGHLIGHT);
}

/** Scrolls the page so the match sits near the middle, unless it is in view. */
function scrollToRange(range: Range): void {
  const rect = range.getBoundingClientRect();
  const scroller = (range.startContainer.parentElement ?? document.body).closest(".content");
  if (!scroller) return;
  const box = scroller.getBoundingClientRect();
  // Keep clear of the toolbar and the find bar at the top.
  const top = box.top + 120;
  const bottom = box.bottom - 40;
  if (rect.top >= top && rect.bottom <= bottom) return;
  scroller.scrollBy({ top: rect.top - (box.top + box.height / 2), behavior: "auto" });
}

/** Replaces one match, keeping the formatting of its first character. */
export function replaceMatch(view: EditorView, match: Match, replacement: string): void {
  view.dispatch(view.state.tr.insertText(replacement, match.from, match.to));
}

/** Replaces every match in one step of the undo history. */
export function replaceAll(view: EditorView, matches: Match[], replacement: string): void {
  const tr = view.state.tr;
  // From the end, so earlier positions stay valid.
  for (const match of [...matches].reverse()) tr.insertText(replacement, match.from, match.to);
  view.dispatch(tr);
}
