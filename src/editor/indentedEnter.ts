import { createExtension } from "@blocknote/core";

/**
 * Enter on an empty line indented under a paragraph keeps the indent: a new
 * empty line follows at the same level, as in a text editor. BlockNote would
 * outdent it instead, which sends the caret back toward the left edge.
 * Shift+Tab or Backspace still outdent. Under list items BlockNote's outdent
 * stays, as it is how a nested list ends.
 */
export const indentedEnter = createExtension({
  key: "indentedEnter",
  keyboardShortcuts: {
    Enter: ({ editor }) => {
      if (!editor.prosemirrorState.selection.empty) return false;
      const block = editor.getTextCursorPosition().block;
      if (block.type !== "paragraph" || block.children.length > 0) return false;
      if (Array.isArray(block.content) && block.content.length > 0) return false;
      const parent = editor.getParentBlock(block.id);
      if (parent?.type !== "paragraph") return false;
      editor.insertBlocks([{ type: "paragraph" }], block, "after");
      // The new block gets its id once inserted, so it is found as the next one.
      const added = editor.getNextBlock(block.id);
      if (added) editor.setTextCursorPosition(added, "start");
      return true;
    },
  },
});
