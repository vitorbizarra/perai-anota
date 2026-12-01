import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";

import { t } from "../i18n";
import { pageLinksToLinks } from "../editor/pageLinks";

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

/** Converts a stored page to Markdown, with its icon and title as the top heading. */
export function pageToMarkdown(title: string, content: string, icon: string | null = null): string {
  const blocks = pageLinksToLinks(parseBlocks(content));
  converter ??= BlockNoteEditor.create();
  const body = blocks.length > 0 ? converter.blocksToMarkdownLossy(blocks).trim() : "";
  const heading = `# ${icon ? `${icon} ` : ""}${title || t("untitledPage")}`;
  return body ? `${heading}\n\n${body}\n` : `${heading}\n`;
}
