import type { BlockNoteEditor, PartialBlock, TableContent } from "@blocknote/core";

import { inlineToText } from "./plainText";

type AnyEditor = BlockNoteEditor<any, any, any>;

/** Narrowest a column gets; a table with too many columns keeps scrolling sideways. */
const MIN_COLUMN_WIDTH = 60;

/**
 * Whole widths that add up to `available`, in the same proportion as `widths`.
 * Columns that would get too narrow stay at the minimum, and the others share
 * what is left.
 */
export function fitWidths(widths: number[], available: number): number[] {
  const fixed = new Set<number>();
  for (;;) {
    const free = widths.map((_, index) => index).filter((index) => !fixed.has(index));
    const space = available - fixed.size * MIN_COLUMN_WIDTH;
    const total = free.reduce((sum, index) => sum + widths[index], 0);
    const narrow = free.filter((index) => (widths[index] / total) * space < MIN_COLUMN_WIDTH);
    if (narrow.length > 0) {
      narrow.forEach((index) => fixed.add(index));
      continue;
    }
    const fitted = widths.map((width, index) =>
      fixed.has(index) ? MIN_COLUMN_WIDTH : Math.floor((width / total) * space),
    );
    // The pixels lost to rounding go to the last column that can take them.
    const last = free[free.length - 1];
    if (last !== undefined) fitted[last] += Math.floor(available) - fitted.reduce((sum, width) => sum + width, 0);
    return fitted;
  }
}

/** Resizes the columns of a table so it takes the width of the page, or of the column it is in. */
export function fitTableToWidth(editor: AnyEditor, id: string): void {
  const block = editor.getBlock(id);
  const wrapper = editor.domElement?.querySelector<HTMLElement>(
    `.bn-block-outer[data-id="${CSS.escape(id)}"] .tableWrapper`,
  );
  if (block?.type !== "table" || !wrapper) return;
  const style = getComputedStyle(wrapper);
  // The table's own border, a pixel on each side, goes around the columns.
  const available = wrapper.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2;
  // Columns never resized have no saved width: take the one on screen.
  const columns = wrapper.querySelectorAll("colgroup > col");
  const content = block.content as TableContent<any, any>;
  const saved: (number | null | undefined)[] = content.columnWidths;
  const widths = saved.map((width, index) => width ?? (columns[index]?.getBoundingClientRect().width || 120));
  editor.updateBlock(block, {
    type: "table",
    content: { ...content, columnWidths: fitWidths(widths, available) },
  });
}

/** What BlockNote's table takes at its right, for the button that adds columns, and its border. */
const TABLE_EXTRA_WIDTH = 24;

/**
 * Inserts a table with a header row, as wide as the page: in place of the
 * cursor's line when it is empty, else after it. The cursor goes to its first
 * cell. All in one step, so one undo takes it back.
 */
export function insertTable(editor: AnyEditor): void {
  const current = editor.getTextCursorPosition().block;
  // Measured on the cursor's line, which is as wide as the table's place.
  const line = editor.domElement?.querySelector<HTMLElement>(
    `.bn-block-outer[data-id="${CSS.escape(current.id)}"] .bn-block-content`,
  );
  const available = (line?.clientWidth ?? 0) - TABLE_EXTRA_WIDTH;
  const row = () => ({ cells: ["", "", ""] });
  const table: PartialBlock<any, any, any> = {
    type: "table",
    content: {
      type: "tableContent",
      headerRows: 1,
      columnWidths: available > 0 ? fitWidths([1, 1, 1], available) : undefined,
      rows: [row(), row(), row()],
    },
  };
  editor.transact(() => {
    const empty = current.type === "paragraph" && inlineToText(current.content).trim() === "";
    const [inserted] = empty
      ? editor.replaceBlocks([current], [table]).insertedBlocks
      : editor.insertBlocks([table], current, "after");
    // A line to go on writing, when the table ends the page.
    if (!editor.getNextBlock(inserted.id)) editor.insertBlocks([{ type: "paragraph" }], inserted.id, "after");
    editor.setTextCursorPosition(inserted.id, "start");
  });
}
