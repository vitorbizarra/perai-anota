import type { BlockNoteEditor, TableContent } from "@blocknote/core";

import { getLanguage } from "../i18n";
import { inlineToText } from "./plainText";

type AnyEditor = BlockNoteEditor<any, any, any>;
type AnyTable = TableContent<any, any>;

export type SortDirection = "ascending" | "descending";

function cellText(cell: unknown): string {
  const content = typeof cell === "object" && cell !== null && "content" in cell ? cell.content : cell;
  return inlineToText(content).trim();
}

const span = (cell: unknown): number => {
  const props = (cell as { props?: { colspan?: number; rowspan?: number } })?.props;
  return Math.max(props?.colspan ?? 1, props?.rowspan ?? 1);
};

/** Whether the rows can be reordered: there are at least two, and no merged cells. */
export function canSortTable(content: AnyTable): boolean {
  return (
    content.rows.length - (content.headerRows ?? 0) > 1 &&
    content.rows.every((row) => row.cells.every((cell) => span(cell) === 1))
  );
}

/**
 * The number or date a cell stands for, to compare it by value: `R$ 1.234,50`,
 * `12%`, `2026-12-22`, `22/12/2026`. Null when it is neither. Separators and
 * the order of day and month follow the app's language.
 */
function cellValue(text: string): number | null {
  const portuguese = getLanguage() === "pt-BR";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3]);
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (slashed) {
    const [day, month] = portuguese ? [slashed[1], slashed[2]] : [slashed[2], slashed[1]];
    return Date.UTC(+slashed[3], +month - 1, +day);
  }
  const bare = text.replace(/^([+-]?)\s*(?:R\$|US\$|[$€£])\s*/, "$1").replace(/\s*%$/, "").replace(/−/g, "-");
  const [thousands, decimal] = portuguese ? ["\\.", ","] : [",", "\\."];
  const grouped = new RegExp(`^[+-]?\\d{1,3}(${thousands}\\d{3})+(${decimal}\\d+)?$`);
  let number = bare;
  if (grouped.test(bare)) number = bare.replace(new RegExp(thousands, "g"), "");
  number = number.replace(",", ".");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(number) ? Number(number) : null;
}

/** Sorts the rows of a table, below its header, by one column. Empty cells go last. */
export function sortTable(editor: AnyEditor, id: string, column: number, direction: SortDirection): void {
  const block = editor.getBlock(id);
  if (block?.type !== "table") return;
  const content = block.content as AnyTable;
  if (!canSortTable(content)) return;
  const header = content.headerRows ?? 0;
  const rows = content.rows.slice(header).map((row) => {
    const text = cellText(row.cells[column]);
    return { row, text, value: cellValue(text) };
  });
  const collator = new Intl.Collator(getLanguage(), { numeric: true, sensitivity: "base" });
  const sign = direction === "ascending" ? 1 : -1;
  // Compared as numbers or dates only when the whole column is made of them.
  const byValue = rows.every(({ text, value }) => text === "" || value !== null);
  rows.sort((a, b) => {
    if (a.text === "" || b.text === "") return Number(a.text === "") - Number(b.text === "");
    return sign * (byValue ? a.value! - b.value! : collator.compare(a.text, b.text));
  });
  editor.updateBlock(block, {
    type: "table",
    content: { ...content, rows: [...content.rows.slice(0, header), ...rows.map(({ row }) => row)] },
  });
}
