/**
 * The question and the explanation of a quiz are short Markdown: text with
 * `$...$` formulas, `` `code` `` and `**bold**`, plus tables, fenced code and
 * `$$` formulas on lines of their own. This splits that Markdown into parts,
 * to draw (`QuizContent.tsx`) and to edit (`QuizContentEditor.tsx`), and puts
 * it back together.
 */

export type TableAlign = "left" | "center" | "right" | null;

export type QuizPart =
  | { type: "text"; text: string }
  | { type: "code"; language: string; code: string }
  /** The first row is the header; every row has the same number of cells. */
  | { type: "table"; rows: string[][]; align: TableAlign[] }
  | { type: "math"; latex: string };

export type QuizElement = Exclude<QuizPart, { type: "text" }>;

const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
const DELIMITER_CELL = /^:?-+:?$/;

/** Index of the line that closes the fence opened by `fence`, or -1. */
function closingFence(lines: readonly string[], from: number, fence: string): number {
  return lines.findIndex((line, index) => {
    if (index < from) return false;
    const mark = line.trim();
    return mark.length >= fence.length && mark === fence[0].repeat(mark.length);
  });
}

/** The cells of a table line; `\|` is a bar inside a cell. */
function tableCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  return text.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

/** The alignments in a table's `| --- | :-: |` line; null when it is not one. */
function tableDelimiter(line: string | undefined): TableAlign[] | null {
  if (!line?.includes("|")) return null;
  const cells = tableCells(line);
  if (!cells.every((cell) => DELIMITER_CELL.test(cell))) return null;
  return cells.map((cell) => {
    const right = cell.endsWith(":");
    if (cell.startsWith(":")) return right ? "center" : "left";
    return right ? "right" : null;
  });
}

/** Splits a question or an explanation into its parts. */
export function parseQuizContent(markdown: string): QuizPart[] {
  const lines = markdown.split(/\r?\n/);
  const parts: QuizPart[] = [];
  let text: string[] = [];
  const add = (part: QuizElement) => {
    flush();
    parts.push(part);
  };
  const flush = () => {
    const joined = text.join("\n").replace(/^(?:[^\S\n]*\n)+|\s+$/g, "");
    if (joined) parts.push({ type: "text", text: joined });
    text = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    if (fence) {
      const end = closingFence(lines, i + 1, fence[1]);
      if (end >= 0) {
        add({ type: "code", language: fence[2], code: lines.slice(i + 1, end).join("\n") });
        i = end;
        continue;
      }
    }

    const trimmed = line.trim();
    if (trimmed.startsWith("$$")) {
      const single = /^\$\$(.+)\$\$$/.exec(trimmed);
      if (single && !single[1].includes("$$")) {
        add({ type: "math", latex: single[1].trim() });
        continue;
      }
      const end = trimmed === "$$" ? lines.findIndex((l, index) => index > i && l.trim() === "$$") : -1;
      if (end >= 0) {
        add({ type: "math", latex: lines.slice(i + 1, end).join("\n").trim() });
        i = end;
        continue;
      }
    }

    const align = line.includes("|") ? tableDelimiter(lines[i + 1]) : null;
    if (align) {
      const header = tableCells(line);
      if (header.length === align.length) {
        const rows = [header];
        i += 1;
        while (i + 1 < lines.length && lines[i + 1].includes("|")) {
          i += 1;
          const cells = tableCells(lines[i]);
          rows.push(header.map((_, column) => cells[column] ?? ""));
        }
        add({ type: "table", rows, align });
        continue;
      }
    }

    text.push(line);
  }
  flush();
  return parts;
}

function tableToMarkdown(rows: readonly string[][], align: readonly TableAlign[]): string {
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  const cell = (text: string) => text.replace(/\s*\n\s*/g, " ").trim().replace(/\|/g, "\\|");
  const [header = [], ...body] = rows;
  const delimiter = header.map((_, column) => {
    const side = align[column];
    if (side === "center") return ":-:";
    if (side === "right") return "--:";
    return side === "left" ? ":--" : "---";
  });
  return [line(header.map(cell)), line(delimiter), ...body.map((row) => line(row.map(cell)))].join("\n");
}

/** Whether a part holds nothing worth keeping. */
export function isEmptyPart(part: QuizPart): boolean {
  if (part.type === "text") return part.text.trim() === "";
  if (part.type === "code") return part.code.trim() === "";
  if (part.type === "math") return part.latex.trim() === "";
  return part.rows.every((row) => row.every((cell) => cell.trim() === ""));
}

/** The parts as Markdown, without the empty ones. */
export function quizContentToMarkdown(parts: readonly QuizPart[]): string {
  return parts
    .filter((part) => !isEmptyPart(part))
    .map((part) => {
      if (part.type === "text") return part.text;
      if (part.type === "table") return tableToMarkdown(part.rows, part.align);
      // A blank line would do no harm, but `$$` must stay alone on its line.
      if (part.type === "math") return `$$\n${part.latex.trim()}\n$$`;
      // More backticks than the code holds, so a fence inside it does not close it.
      const longest = Math.max(0, ...(part.code.match(/`+/g) ?? []).map((run) => run.length));
      const fence = "`".repeat(Math.max(3, longest + 1));
      return `${fence}${part.language}\n${part.code}\n${fence}`;
    })
    .join("\n\n");
}

/** The words of a question or an explanation, without the Markdown of its tables and code. */
export function quizContentToText(markdown: string): string {
  return parseQuizContent(markdown)
    .map((part) => {
      if (part.type === "text") return part.text;
      if (part.type === "code") return part.code;
      if (part.type === "math") return part.latex;
      return part.rows.map((row) => row.filter(Boolean).join(" ")).join(" ");
    })
    .join(" ");
}
