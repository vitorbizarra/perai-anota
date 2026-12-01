import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";

import { t } from "../i18n";
import { pageLinksToLinks } from "../editor/pageLinks";
import { isImageIcon } from "../ui/IconContent";

// A detached editor used only to convert stored documents, so pages that are
// not open can be exported too. Created on first use.
let converter: BlockNoteEditor | null = null;

function parseBlocks(content: string): PartialBlock[] {
  try {
    const parsed: unknown = JSON.parse(content);
    return Array.isArray(parsed) ? (parsed as PartialBlock[]) : [];
  } catch {
    return [];
  }
}

/**
 * Markdown has no columns, and the converter's default schema does not know
 * them: their blocks are put one after another, column by column.
 */
function flattenColumns(blocks: readonly PartialBlock[]): PartialBlock[] {
  return blocks.flatMap((block) => {
    const { type, children } = block as { type?: string; children?: PartialBlock[] };
    if (type === "columnList" || type === "column") return flattenColumns(children ?? []);
    return children?.length ? [{ ...block, children: flattenColumns(children) } as PartialBlock] : [block];
  });
}

/** Converts a stored page to Markdown, with its emoji and title as the top heading. */
export function pageToMarkdown(title: string, content: string, icon: string | null = null): string {
  const blocks = flattenColumns(pageLinksToLinks(parseBlocks(content)));
  converter ??= BlockNoteEditor.create();
  const body = blocks.length > 0 ? converter.blocksToMarkdownLossy(blocks).trim() : "";
  // An uploaded image icon is a file of the app, so it is left out.
  const emoji = icon && !isImageIcon(icon) ? `${icon} ` : "";
  const heading = `# ${emoji}${title || t("untitledPage")}`;
  return body ? `${heading}\n\n${body}\n` : `${heading}\n`;
}
