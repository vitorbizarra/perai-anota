import { codeBlockOptions } from "@blocknote/code-block";

// Stored documents can hold what BlockNote refuses to draw: pages written as
// Markdown by the MCP server or an import kept a code block's language as
// written (`bash`, `ts`), while BlockNote only accepts the ids of its language
// list, and kept bold or italic on inline code, which the code mark excludes.
// Either one stopped the page from opening. Fixed here when a page is read, so
// pages already saved like that open again.

const languageIds = new Map<string, string>();
for (const [id, { aliases }] of Object.entries(codeBlockOptions.supportedLanguages)) {
  languageIds.set(id.toLowerCase(), id);
  for (const alias of aliases ?? []) languageIds.set(alias.toLowerCase(), id);
}

/** The id BlockNote knows for a code block language, or plain text. */
export function codeLanguage(language: unknown): string {
  if (typeof language !== "string") return "text";
  return languageIds.get(language.trim().toLowerCase()) ?? "text";
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Inline content: code keeps no other style; link text is fixed too. */
function normalizeInline(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  return content.map((item) => {
    if (!isObject(item)) return item;
    if (item.type === "link") return { ...item, content: normalizeInline(item.content) };
    const styles = item.styles;
    if (isObject(styles) && styles.code === true && Object.keys(styles).length > 1) {
      return { ...item, styles: { code: true } };
    }
    return item;
  });
}

function normalizeBlock(block: unknown): unknown {
  if (!isObject(block)) return block;
  const fixed: Json = { ...block };
  if (block.type === "codeBlock" && isObject(block.props)) {
    const language = codeLanguage(block.props.language);
    if (language !== block.props.language) fixed.props = { ...block.props, language };
  }
  const content = block.content;
  if (Array.isArray(content)) {
    fixed.content = normalizeInline(content);
  } else if (isObject(content) && Array.isArray(content.rows)) {
    fixed.content = {
      ...content,
      rows: content.rows.map((row: unknown) =>
        isObject(row) && Array.isArray(row.cells)
          ? {
              ...row,
              // A cell is a tableCell object, or its inline content in older documents.
              cells: row.cells.map((cell: unknown) =>
                isObject(cell)
                  ? { ...cell, content: normalizeInline(cell.content) }
                  : normalizeInline(cell),
              ),
            }
          : row,
      ),
    };
  }
  if (Array.isArray(block.children)) fixed.children = block.children.map(normalizeBlock);
  return fixed;
}

/** A stored document with what BlockNote would refuse fixed. */
export function normalizeBlocks<T>(blocks: readonly T[]): T[] {
  return blocks.map((block) => normalizeBlock(block) as T);
}
