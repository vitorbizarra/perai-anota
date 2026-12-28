// Extracts the plain text of a BlockNote document, used to feed the search index.
// Typed loosely on purpose so it also copes with custom blocks and inline content.

import { quizToText } from "./quizFormat";

interface InlineLike {
  type: string;
  text?: string;
  content?: unknown;
  props?: { title?: unknown; latex?: unknown };
}

interface TableContentLike {
  type: "tableContent";
  rows: { cells: unknown[] }[];
}

interface BlockLike {
  type?: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: BlockLike[];
}

function isTableContent(content: unknown): content is TableContentLike {
  return (
    typeof content === "object" &&
    content !== null &&
    (content as { type?: unknown }).type === "tableContent"
  );
}

/** The text of inline content, with page links by the title they show. */
export function inlineToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((item: InlineLike) => {
      if (typeof item.text === "string") return item.text;
      // Links to other pages are searchable by the title they show.
      if (item.type === "pageLink") return String(item.props?.title ?? "");
      // A formula is found by its LaTeX.
      if (item.type === "inlineMath") return String(item.props?.latex ?? "");
      return inlineToText(item.content);
    })
    .join("");
}

function cellToText(cell: unknown): string {
  // Table cells are either inline content arrays or `{ type: "tableCell", content }`.
  if (Array.isArray(cell)) return inlineToText(cell);
  if (typeof cell === "object" && cell !== null && "content" in cell) {
    return inlineToText((cell as { content: unknown }).content);
  }
  return "";
}

function blockToLines(block: BlockLike, lines: string[]): void {
  if (block.type === "math") {
    const latex = block.props?.latex;
    if (typeof latex === "string" && latex.trim()) lines.push(latex.trim());
  } else if (block.type === "quiz") {
    // A quiz is found by its question, alternatives and explanation.
    const text = quizToText(block.props ?? {});
    if (text) lines.push(text);
  } else if (block.type === "secret") {
    // A secret field is found by its label, never by its value.
    const label = block.props?.label;
    if (typeof label === "string" && label.trim()) lines.push(label.trim());
  } else if (block.type === "linkCard") {
    // A link card is found by what it shows.
    const { title, description, siteName } = block.props ?? {};
    const text = [title, description, siteName].filter((part) => typeof part === "string" && part).join(" ");
    if (text) lines.push(text);
  } else if (isTableContent(block.content)) {
    for (const row of block.content.rows) {
      const text = row.cells.map(cellToText).filter(Boolean).join(" ");
      if (text) lines.push(text);
    }
  } else {
    const text = inlineToText(block.content);
    if (text) lines.push(text);
  }
  for (const child of block.children ?? []) blockToLines(child, lines);
}

export function extractPlainText(blocks: readonly BlockLike[]): string {
  const lines: string[] = [];
  for (const block of blocks) blockToLines(block, lines);
  return lines.join("\n");
}
