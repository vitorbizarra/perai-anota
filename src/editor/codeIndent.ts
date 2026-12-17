import { createExtension, type BlockNoteEditor } from "@blocknote/core";

/**
 * Indentation in code blocks, as in VS Code:
 * - Enter starts the new line with the current line's indent. Enter after two
 *   empty lines at the end still leaves the block, as in BlockNote, even when
 *   those lines kept an indent.
 * - Tab indents to the next indent stop; with a selection over several lines,
 *   it indents those lines.
 * - Shift+Tab removes one indent level from the current or selected lines.
 *
 * The indent is a tab when the block's lines start with tabs, else as many
 * spaces as its least indented line (2 when nothing is indented yet).
 */
export const codeIndent = createExtension({
  key: "codeIndent",
  // Ahead of the code block's own Enter and Tab, which only add a line break
  // or two spaces, and of the Shift+Tab that would un-nest the whole block.
  runsBefore: ["code-block-keyboard-shortcuts"],
  keyboardShortcuts: {
    Enter: ({ editor }) =>
      editor.transact((tr) => {
        const { block, nextBlock } = editor.getTextCursorPosition();
        if (block.type !== "codeBlock" || !tr.selection.empty) return false;
        const { $from } = tr.selection;
        const text = $from.parent.textContent;
        const offset = $from.parentOffset;
        const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
        const indent = /^[ \t]*/.exec(text.slice(lineStart, offset))![0];
        if (!indent) return false;
        const blankEnd = offset === text.length ? /\n[ \t]*\n[ \t]*$/.exec(text) : null;
        if (blankEnd) {
          // Two empty lines at the end: leave the block, as BlockNote does.
          tr.delete($from.pos - blankEnd[0].length, $from.pos);
          if (nextBlock) {
            editor.setTextCursorPosition(nextBlock, "start");
          } else {
            const [added] = editor.insertBlocks([{ type: "paragraph" }], block, "after");
            editor.setTextCursorPosition(added, "start");
          }
          return true;
        }
        tr.insertText("\n" + indent);
        return true;
      }),
    Tab: ({ editor }) => editor.transact((tr) => indentLines(tr, editor.getTextCursorPosition().block.type, 1)),
    "Shift-Tab": ({ editor }) =>
      editor.transact((tr) => indentLines(tr, editor.getTextCursorPosition().block.type, -1)),
  },
});

/** The ProseMirror transaction `editor.transact` hands over. */
type Transaction = Parameters<Parameters<BlockNoteEditor["transact"]>[0]>[0];

/** The block's indent unit: a tab, or the fewest leading spaces of an indented line. */
function indentUnit(text: string): string {
  const indents = text
    .split("\n")
    .map((line) => /^[ \t]*/.exec(line)![0])
    .filter((indent) => indent.length > 0);
  if (indents.some((indent) => indent.startsWith("\t"))) return "\t";
  const spaces = indents.map((indent) => indent.length).filter((n) => n >= 2);
  return " ".repeat(spaces.length > 0 ? Math.min(8, Math.min(...spaces)) : 2);
}

/**
 * Tab (`direction` 1) or Shift+Tab (-1) in a code block. Returns false outside
 * one, so the keys keep their usual meaning there.
 */
function indentLines(tr: Transaction, blockType: string, direction: 1 | -1): boolean {
  if (blockType !== "codeBlock") return false;
  const { $from, $to } = tr.selection;
  if ($from.parent !== $to.parent) return false;
  const text = $from.parent.textContent;
  const start = $from.start();
  const unit = indentUnit(text);
  const from = $from.parentOffset;
  const to = $to.parentOffset;

  // Tab inside a line, or over part of one: type up to the next indent stop.
  if (direction === 1 && !text.slice(from, to).includes("\n")) {
    const lineStart = text.lastIndexOf("\n", from - 1) + 1;
    const column = from - lineStart;
    const insert = unit === "\t" ? "\t" : " ".repeat(unit.length - (column % unit.length));
    tr.insertText(insert, start + from, start + to);
    return true;
  }

  // Each line the selection touches; a selection ending at a line's start
  // leaves that line alone, as in VS Code.
  const lineStarts: number[] = [];
  const last = to > from && text[to - 1] === "\n" ? to - 1 : to;
  for (let i = text.lastIndexOf("\n", from - 1) + 1; i <= last; i = text.indexOf("\n", i) + 1) {
    lineStarts.push(i);
    if (text.indexOf("\n", i) === -1) break;
  }

  // From the last line up, so earlier positions stay valid.
  for (const lineStart of lineStarts.reverse()) {
    const pos = start + lineStart;
    if (direction === 1) {
      const lineEnd = text.indexOf("\n", lineStart);
      const empty = (lineEnd === -1 ? text.length : lineEnd) === lineStart;
      if (!empty || lineStarts.length === 1) tr.insertText(unit, pos);
    } else {
      const indent = /^[ \t]*/.exec(text.slice(lineStart))![0];
      const remove = indent.startsWith("\t") ? 1 : Math.min(indent.length, unit === "\t" ? 1 : unit.length);
      if (remove > 0) tr.delete(pos, pos + remove);
    }
  }
  return true;
}
