import { createExtension } from "@blocknote/core";

/**
 * Enter in a code block starts the new line with the current line's indent
 * (its leading spaces and tabs), as code editors do. Enter after two empty
 * lines at the end still leaves the block, as in BlockNote, even when those
 * lines kept an indent.
 */
export const codeIndent = createExtension({
  key: "codeIndent",
  // Ahead of the code block's own Enter, which only adds a line break.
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
  },
});
