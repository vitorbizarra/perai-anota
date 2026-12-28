import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";

import { t } from "../i18n";
import { normalizeBlocks } from "../editor/normalizeContent";
import { pageLinksToLinks } from "../editor/pageLinks";
import { quizToMarkdown, type QuizProps } from "../editor/quizFormat";
import { secretToMarkdown, type SecretProps } from "../editor/secretFormat";
import { isImageIcon } from "../ui/IconContent";

// A detached editor used only to convert stored documents, so pages that are
// not open can be exported too. Created on first use.
let converter: BlockNoteEditor | null = null;

function parseBlocks(content: string): PartialBlock[] {
  try {
    const parsed: unknown = JSON.parse(content);
    return Array.isArray(parsed) ? normalizeBlocks(parsed as PartialBlock[]) : [];
  } catch {
    return [];
  }
}

/**
 * Makes blocks the converter's default schema does not know into ones it
 * does. Markdown has no columns: their blocks are put one after another,
 * column by column. A link card becomes a plain link.
 */
function flattenColumns(blocks: readonly PartialBlock[]): PartialBlock[] {
  return blocks.flatMap((block) => {
    const { type, children } = block as { type?: string; children?: PartialBlock[] };
    if (type === "columnList" || type === "column") return flattenColumns(children ?? []);
    if (type === "linkCard") {
      const { href, title } = (block as { props: { href: string; title: string } }).props;
      return [{ type: "paragraph", content: [{ type: "link", href, content: title || href }] }];
    }
    return children?.length ? [{ ...block, children: flattenColumns(children) } as PartialBlock] : [block];
  });
}

/**
 * Formulas, quizzes and secret fields, which the converter does not know, wait
 * as placeholder words while it runs and become `$...$` (inline), `$$...$$`
 * (block) or a ```quiz or ```secret block afterwards: written as text they would come out escaped or
 * broken across lines.
 */
class Formulas {
  private latex: string[] = [];
  /** Quizzes and secret fields, as Markdown. */
  private fences: string[] = [];

  private placeholder(latex: string, block: boolean): string {
    this.latex.push(latex.trim());
    return `PERAIMATH${block ? "B" : "I"}${this.latex.length - 1}X`;
  }

  /** `blocks` with each formula replaced by its placeholder. */
  hide(blocks: readonly PartialBlock[]): PartialBlock[] {
    return blocks.map((block) => {
      const { type, props, content, children } = block as {
        type?: string;
        props?: { latex?: string };
        content?: unknown;
        children?: PartialBlock[];
      };
      if (type === "math") {
        const text = this.placeholder(props?.latex ?? "", true);
        return { type: "paragraph", content: [{ type: "text", text, styles: {} }] } as PartialBlock;
      }
      if (type === "quiz" || type === "secret") {
        this.fences.push(
          type === "quiz"
            ? quizToMarkdown((props ?? {}) as Partial<QuizProps>)
            : secretToMarkdown((props ?? {}) as Partial<SecretProps>),
        );
        const text = `PERAIFENCE${this.fences.length - 1}X`;
        return { type: "paragraph", content: [{ type: "text", text, styles: {} }] } as PartialBlock;
      }
      const fixed = { ...block } as Record<string, unknown>;
      if (content !== undefined) fixed.content = this.hideInline(content);
      if (children?.length) fixed.children = this.hide(children);
      return fixed as PartialBlock;
    });
  }

  private hideInline(content: unknown): unknown {
    if (Array.isArray(content)) {
      return content.map((item: unknown) => {
        if (typeof item !== "object" || item === null) return item;
        const inline = item as { type?: string; props?: { latex?: string }; content?: unknown };
        if (inline.type === "inlineMath") {
          return { type: "text", text: this.placeholder(inline.props?.latex ?? "", false), styles: {} };
        }
        return inline.content === undefined ? item : { ...inline, content: this.hideInline(inline.content) };
      });
    }
    // Table content: rows of cells, each a tableCell or its inline content.
    if (typeof content === "object" && content !== null && Array.isArray((content as { rows?: unknown }).rows)) {
      const table = content as { rows: { cells: unknown[] }[] };
      return {
        ...table,
        rows: table.rows.map((row) => ({
          ...row,
          cells: row.cells.map((cell) =>
            Array.isArray(cell)
              ? this.hideInline(cell)
              : typeof cell === "object" && cell !== null
                ? { ...cell, content: this.hideInline((cell as { content?: unknown }).content) }
                : cell,
          ),
        })),
      };
    }
    return content;
  }

  /** `markdown` with the placeholders turned back into what they stand for. */
  restore(markdown: string): string {
    return markdown
      .replace(/PERAIFENCE(\d+)X/g, (_, index: string) => this.fences[Number(index)] ?? "")
      .replace(/PERAIMATH([BI])(\d+)X/g, (_, kind: string, index: string) => {
        const latex = this.latex[Number(index)] ?? "";
        return kind === "B" ? `$$\n${latex}\n$$` : `$${latex}$`;
      });
  }
}

/** A label name as a YAML list item: bare when plain, else a quoted string. */
function yamlValue(name: string): string {
  const plain =
    /^[\p{L}\p{N}][\p{L}\p{N} _.\-]*$/u.test(name) &&
    !/^\d/.test(name) &&
    // Words YAML reads as booleans or null.
    !/^(true|false|yes|no|on|off|null)$/i.test(name) &&
    name.trim() === name;
  return plain ? name : JSON.stringify(name);
}

/**
 * Front matter holding a page's labels, as other Markdown apps read it; the
 * import reads it back. Empty when the page has no labels.
 */
function frontMatter(labels: readonly string[]): string {
  if (labels.length === 0) return "";
  return `---\nlabels:\n${labels.map((name) => `  - ${yamlValue(name)}`).join("\n")}\n---\n\n`;
}

/**
 * Converts a stored page to Markdown, with its emoji and title as the top
 * heading and, when given, its label names as front matter.
 */
export function pageToMarkdown(
  title: string,
  content: string,
  icon: string | null = null,
  labels: readonly string[] = [],
): string {
  const formulas = new Formulas();
  const blocks = formulas.hide(flattenColumns(pageLinksToLinks(parseBlocks(content))));
  converter ??= BlockNoteEditor.create();
  const body = blocks.length > 0 ? formulas.restore(converter.blocksToMarkdownLossy(blocks)).trim() : "";
  // An uploaded image icon is a file of the app, so it is left out.
  const emoji = icon && !isImageIcon(icon) ? `${icon} ` : "";
  const heading = `# ${emoji}${title || t("untitledPage")}`;
  const page = body ? `${heading}\n\n${body}\n` : `${heading}\n`;
  return frontMatter(labels) + page;
}
