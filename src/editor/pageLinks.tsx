import { useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { createReactInlineContentSpec } from "@blocknote/react";

import { getPage } from "../api/pages";
import { t } from "../i18n";
import { PageGlyph } from "../sidebar/PageGlyph";
import { RestoreIcon, TabIcon, TrashIcon } from "../sidebar/icons";
import { ContextMenu, type ContextMenuEntry } from "../ui/ContextMenu";

/**
 * Links to other pages are stored as `pageLink` inline content holding the
 * page id and a copy of its title. On screen they always show the page's
 * current title; the copy keeps Markdown, search and the MCP server readable.
 * In Markdown a page link is `[title](perai-anota://page/<id>)`, which the
 * Rust side turns back into a `pageLink` (see `markdown.rs`).
 *
 * A link written as `[[Title]]` (from Markdown or another app) has page id 0
 * until a page with that title exists: clicking it opens that page, or
 * creates it.
 */
export const PAGE_LINK_PREFIX = "perai-anota://page/";

export interface LinkedPage {
  id: number;
  title: string;
  icon: string | null;
  private: boolean;
  /** Private and locked: `title` is only a placeholder. */
  locked: boolean;
}

// --- Pages known to the app, kept up to date by App -------------------------

let knownPages = new Map<number, LinkedPage>();
/** Last title seen for each page, kept after it leaves, for links to it. */
const lastTitles = new Map<number, string>();
let openPageHandler: (id: number, newTab?: boolean) => void = () => {};
let restorePageHandler: (id: number) => void = () => {};
let createPageHandler: (title: string) => Promise<number | null> = async () => null;
const listeners = new Set<() => void>();

/** Tells page links the current titles and icons of the workspace's pages. */
export function setLinkedPages(pages: readonly LinkedPage[]): void {
  knownPages = new Map(pages.map((page) => [page.id, page]));
  for (const page of pages) {
    // A private title must not outlive locking, nor be copied into other pages.
    if (page.private) lastTitles.delete(page.id);
    else lastTitles.set(page.id, page.title);
  }
  for (const listener of listeners) listener();
}

/** What clicking a page link does: App opens the page, in a new tab with Ctrl+click or the middle button. */
export function setOpenPageHandler(handler: (id: number, newTab?: boolean) => void): void {
  openPageHandler = handler;
}

/** What "Restore" on a link to a trashed page does: App restores the page. */
export function setRestorePageHandler(handler: (id: number) => void): void {
  restorePageHandler = handler;
}

/** What clicking a link to a page that does not exist yet does: App creates it. */
export function setCreatePageHandler(handler: (title: string) => Promise<number | null>): void {
  createPageHandler = handler;
}

/** The workspace's page with this title, ignoring case, if there is one. */
function pageTitled(title: string): LinkedPage | undefined {
  const wanted = title.trim().toLocaleLowerCase();
  if (!wanted) return undefined;
  let found: LinkedPage | undefined;
  for (const page of knownPages.values()) {
    if (!page.locked && page.title.trim().toLocaleLowerCase() === wanted && (!found || page.id < found.id)) found = page;
  }
  return found;
}

/** The workspace's pages, for the mention menu. */
export function linkablePages(): LinkedPage[] {
  return [...knownPages.values()].filter((page) => !page.locked);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The linked page; a link known only by its title finds it by title. */
function useLinkedPage(id: number, title: string): LinkedPage | undefined {
  return useSyncExternalStore(subscribe, () => (id > 0 ? knownPages.get(id) : pageTitled(title)));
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
    render: ({ inlineContent, editor, getPos }) => {
      const { pageId, title } = inlineContent.props;
      const page = useLinkedPage(pageId, title);
      const unresolved = pageId <= 0;
      // The menu of a link to a page here (open in a new tab), or of one to a
      // missing page (restore it, or remove the link).
      const [menu, setMenu] = useState<{ x: number; y: number; missing: boolean; trashed: boolean } | null>(
        null,
      );
      // A page that is no longer here (trashed or moved away) keeps its old
      // title: the last one seen in this session, else the copy in the link.
      const label = (page ? page.title : (lastTitles.get(pageId) ?? title)) || t("untitledPage");

      /** Points this link at page `id`, for good. */
      const setTarget = (id: number) => {
        editor.transact((tr) => {
          const pos = getPos();
          const node = typeof pos === "number" ? tr.doc.nodeAt(pos) : null;
          if (node) tr.setNodeMarkup(pos as number, undefined, { ...node.attrs, pageId: id });
        });
      };

      /**
       * A link known only by its title opens the page with that title, and
       * creates it when there is none; either way the link keeps its id.
       */
      const openByTitle = (newTab: boolean) => {
        if (page) {
          if (editor.isEditable) setTarget(page.id);
          openPageHandler(page.id, newTab);
          return;
        }
        if (!editor.isEditable) return;
        void createPageHandler(title).then((id) => {
          if (id === null) return;
          setTarget(id);
          openPageHandler(id, newTab);
        });
      };

      /** Follows the link: opens its page (in a new tab when asked) or offers a way out. */
      const follow = (newTab: boolean, x: number, y: number) => {
        if (unresolved) openByTitle(newTab);
        else if (page) openPageHandler(pageId, newTab);
        else if (editor.isEditable) openMissingMenu(x, y);
      };

      /** Deletes this link, with the space inserted after it. */
      const removeLink = () => {
        editor.transact((tr) => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          let end = pos + 1;
          if (end < tr.doc.content.size && tr.doc.textBetween(end, end + 1) === " ") end += 1;
          tr.delete(pos, end);
        });
      };

      // A missing page offers a way out: restore it when it is in the trash, or
      // drop the link. Asking the backend tells a trashed page from one moved
      // to another workspace or deleted for good.
      const openMissingMenu = (x: number, y: number) => {
        getPage(pageId)
          .then((found) => setMenu({ x, y, missing: true, trashed: found.deletedAt !== null }))
          .catch(() => setMenu({ x, y, missing: true, trashed: false }));
      };

      const menuEntries: ContextMenuEntry[] = !menu?.missing
        ? [
            {
              label: t("openInNewTab"),
              icon: <TabIcon />,
              onSelect: () => (unresolved ? openByTitle(true) : openPageHandler(pageId, true)),
            },
          ]
        : [
            ...(menu.trashed
              ? [
                  {
                    label: t("restoreFromTrash"),
                    icon: <RestoreIcon />,
                    onSelect: () => restorePageHandler(pageId),
                  },
                ]
              : []),
            { label: t("removeLink"), icon: <TrashIcon />, danger: true, onSelect: removeLink },
          ];

      return (
        <span
          className={page ? "page-link" : unresolved ? "page-link is-new" : "page-link is-missing"}
          role="link"
          title={page ? t("openPage") : unresolved ? t("pageLinkCreate") : t("pageLinkMissing")}
          onClick={(event) => {
            // Clicks in the menu bubble here through the React portal.
            if (!event.currentTarget.contains(event.target as Node)) return;
            follow(event.ctrlKey || event.metaKey, event.clientX, event.clientY);
          }}
          onMouseDown={(event) => {
            // The middle button would start the webview's autoscroll.
            if (event.button === 1) event.preventDefault();
          }}
          onAuxClick={(event) => {
            if (event.button !== 1 || !event.currentTarget.contains(event.target as Node)) return;
            follow(true, event.clientX, event.clientY);
          }}
          onContextMenu={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) return;
            // A link to a missing page has its own menu, on click.
            if (!page && !unresolved) return;
            if (unresolved && !editor.isEditable) return;
            event.preventDefault();
            setMenu({ x: event.clientX, y: event.clientY, missing: false, trashed: false });
          }}
        >
          <PageGlyph icon={page?.icon ?? null} />
          <span className="page-link-title">{label}</span>
          {menu &&
            createPortal(
              <ContextMenu
                x={menu.x}
                y={menu.y}
                entries={menuEntries}
                onClose={() => setMenu(null)}
              />,
              document.body,
            )}
        </span>
      );
    },
    toExternalHTML: ({ inlineContent }) =>
      inlineContent.props.pageId > 0 ? (
        <a href={`${PAGE_LINK_PREFIX}${inlineContent.props.pageId}`}>
          {inlineContent.props.title || t("untitledPage")}
        </a>
      ) : (
        <span>{`[[${inlineContent.props.title}]]`}</span>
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

/**
 * Refreshes the title copied into each page link, before a page is saved. A
 * page that is not private itself gets no title of a private one, as the Rust
 * side makes sure too (`db::links::hide_sealed_titles`).
 */
export function withCurrentLinkTitles<T>(blocks: readonly T[], sourcePrivate: boolean): T[] {
  return mapBlocks(blocks, (item) => {
    if (item.type !== "pageLink") return item;
    const id = Number(item.props?.pageId);
    const page = knownPages.get(id);
    if (page?.locked && sourcePrivate) return item;
    // A page that just left (e.g. trashed) still has its last title known.
    const current = page?.private && !sourcePrivate ? "" : (page?.title ?? lastTitles.get(id));
    return current !== undefined && current !== item.props?.title
      ? { ...item, props: { ...item.props, title: current } }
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
    // A link to a page that does not exist yet stays `[[Title]]`.
    if (!(id > 0)) return { type: "text", text: `[[${title}]]`, styles: {} };
    return {
      type: "link",
      href: `${PAGE_LINK_PREFIX}${id}`,
      content: [{ type: "text", text: title || t("untitledPage"), styles: {} }],
    };
  });
}
