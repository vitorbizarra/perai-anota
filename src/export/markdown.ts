import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";

import { t } from "../i18n";
import { normalizeBlocks } from "../editor/normalizeContent";
import { pageLinksToLinks } from "../editor/pageLinks";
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
 * column by column. A table of contents becomes `[TOC]`, as other editors
 * write it and the import reads it back, and a link card a plain link.
 */
function flattenColumns(blocks: readonly PartialBlock[]): PartialBlock[] {
  return blocks.flatMap((block) => {
    const { type, children } = block as { type?: string; children?: PartialBlock[] };
    if (type === "columnList" || type === "column") return flattenColumns(children ?? []);
    if (type === "tableOfContents") return [{ type: "paragraph", content: "[TOC]" }];
    if (type === "linkCard") {
      const { href, title } = (block as { props: { href: string; title: string } }).props;
      return [{ type: "paragraph", content: [{ type: "link", href, content: title || href }] }];
    }
    return children?.length ? [{ ...block, children: flattenColumns(children) } as PartialBlock] : [block];
  });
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
  const blocks = flattenColumns(pageLinksToLinks(parseBlocks(content)));
  converter ??= BlockNoteEditor.create();
  const body = blocks.length > 0 ? converter.blocksToMarkdownLossy(blocks).trim() : "";
  // An uploaded image icon is a file of the app, so it is left out.
  const emoji = icon && !isImageIcon(icon) ? `${icon} ` : "";
  const heading = `# ${emoji}${title || t("untitledPage")}`;
  const page = body ? `${heading}\n\n${body}\n` : `${heading}\n`;
  return frontMatter(labels) + page;
}
