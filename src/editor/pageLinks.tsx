import { useSyncExternalStore } from "react";
import { createReactInlineContentSpec } from "@blocknote/react";

import { t } from "../i18n";
import { PageGlyph } from "../sidebar/PageGlyph";

/**
 * Links to other pages are stored as `pageLink` inline content holding the
 * page id and a copy of its title. On screen they always show the page's
 * current title; the copy keeps Markdown, search and the MCP server readable.
 * In Markdown a page link is `[title](perai-anota://page/<id>)`, which the
 * Rust side turns back into a `pageLink` (see `markdown.rs`).
 */
export const PAGE_LINK_PREFIX = "perai-anota://page/";

export interface LinkedPage {
  id: number;
  title: string;
  icon: string | null;
}

// --- Pages known to the app, kept up to date by App -------------------------

let knownPages = new Map<number, LinkedPage>();
let openPageHandler: (id: number) => void = () => {};
const listeners = new Set<() => void>();

/** Tells page links the current titles and icons of the workspace's pages. */
export function setLinkedPages(pages: readonly LinkedPage[]): void {
  knownPages = new Map(pages.map((page) => [page.id, page]));
  for (const listener of listeners) listener();
}

/** What clicking a page link does: App opens the page. */
export function setOpenPageHandler(handler: (id: number) => void): void {
  openPageHandler = handler;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useLinkedPage(id: number): LinkedPage | undefined {
  return useSyncExternalStore(subscribe, () => knownPages.get(id));
}

// --- The inline content -------------------------------------------------------

export const pageLinkSpec = createReactInlineContentSpec(
  {
    type: "pageLink",
    propSchema: {
      pageId: { default: 0 },
      title: { default: "" },
    },
    content: "none",
  },
  {
    render: ({ inlineContent }) => {
      const { pageId, title } = inlineContent.props;
      const page = useLinkedPage(pageId);
      // A page that is no longer here (trashed or moved away) keeps its old title.
      const label = (page ? page.title : title) || t("untitledPage");
      return (
        <span
          className={page ? "page-link" : "page-link is-missing"}
          role="link"
          title={page ? t("openPage") : t("pageLinkMissing")}
          onClick={() => {
            if (page) openPageHandler(pageId);
          }}
        >
          <PageGlyph icon={page?.icon ?? null} />
          <span className="page-link-title">{label}</span>
        </span>
      );
    },
    toExternalHTML: ({ inlineContent }) => (
      <a href={`${PAGE_LINK_PREFIX}${inlineContent.props.pageId}`}>
        {inlineContent.props.title || t("untitledPage")}
      </a>
    ),
  },
);

// --- Helpers for saving and exporting ----------------------------------------

interface InlineLike {
  type?: unknown;
  props?: { pageId?: unknown; title?: unknown };
  content?: unknown;
}

interface BlockLike {
  content?: unknown;
  children?: unknown;
}

/** Maps every inline item of a document, including inside links and tables. */
function mapInline(content: unknown, map: (item: InlineLike) => unknown): unknown {
  if (Array.isArray(content)) {
    return content.map((item: InlineLike) => {
      const mapped = map(item);
      if (mapped !== item) return mapped;
      return Array.isArray(item.content) ? { ...item, content: mapInline(item.content, map) } : item;
    });
  }
  if (typeof content === "object" && content !== null && "rows" in content) {
    const table = content as { rows: { cells: unknown[] }[] };
    return {
      ...table,
      rows: table.rows.map((row) => ({
        ...row,
        cells: row.cells.map((cell) =>
          Array.isArray(cell)
            ? mapInline(cell, map)
            : typeof cell === "object" && cell !== null && "content" in cell
              ? { ...cell, content: mapInline((cell as { content: unknown }).content, map) }
              : cell,
        ),
      })),
    };
  }
  return content;
}

function mapBlocks<T>(blocks: readonly T[], map: (item: InlineLike) => unknown): T[] {
  return blocks.map((block) => {
    const { content, children } = block as BlockLike;
    return {
      ...block,
      content: mapInline(content, map),
      children: Array.isArray(children) ? mapBlocks(children, map) : children,
    };
  });
}

/** Refreshes the title copied into each page link, before a page is saved. */
export function withCurrentLinkTitles<T>(blocks: readonly T[]): T[] {
  return mapBlocks(blocks, (item) => {
    if (item.type !== "pageLink") return item;
    const page = knownPages.get(Number(item.props?.pageId));
    return page && page.title !== item.props?.title
      ? { ...item, props: { ...item.props, title: page.title } }
      : item;
  });
}

/**
 * Turns page links into ordinary Markdown links, so a detached editor with the
 * default schema can convert the document.
 */
export function pageLinksToLinks<T>(blocks: readonly T[]): T[] {
  return mapBlocks(blocks, (item) => {
    if (item.type !== "pageLink") return item;
    const id = Number(item.props?.pageId);
    const title = knownPages.get(id)?.title ?? String(item.props?.title ?? "");
    return {
      type: "link",
      href: `${PAGE_LINK_PREFIX}${id}`,
      content: [{ type: "text", text: title || t("untitledPage"), styles: {} }],
    };
  });
}
