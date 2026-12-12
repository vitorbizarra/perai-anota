import type { SuggestionMenuOptions } from "@blocknote/core/extensions";
import type { DefaultReactSuggestionItem } from "@blocknote/react";

import { format, t } from "../i18n";
import { PageGlyph } from "../sidebar/PageGlyph";
import { PlusIcon } from "../sidebar/icons";
import { fold } from "./findInPage";
import { linkablePages } from "./pageLinks";

/** How many pages the mention menu lists at most. */
const MAX_ITEMS = 10;

/** What the mention menu needs from the editor: inserting the link. */
interface MentionEditor {
  insertInlineContent: (content: never[]) => void;
}

/**
 * "@" opens the menu only at the start of a word, so an e-mail address does
 * not; "[[" always does.
 */
type Transaction = Parameters<NonNullable<SuggestionMenuOptions["shouldOpen"]>>[0];

export function mentionShouldOpen(tr: Transaction): boolean {
  const { $from } = tr.selection;
  if ($from.parentOffset === 0) return true;
  const before = $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset, undefined, "￼");
  return /\s/.test(before);
}

/**
 * The pages whose title holds `query`, ignoring case and accents, those that
 * start with it first; then a way to create a page with that title.
 */
export function getMentionItems(
  editor: MentionEditor,
  rawQuery: string,
  currentPageId: number,
  createPage: (title: string) => Promise<number | null>,
): DefaultReactSuggestionItem[] {
  // With "[[", the user may close the brackets as in other apps.
  const query = rawQuery.replace(/\]+$/, "").trim();
  const needle = fold(query);
  const insertLink = (pageId: number, title: string) =>
    editor.insertInlineContent([
      { type: "pageLink", props: { pageId, title } },
      " ",
    ] as never[]);

  const pages = linkablePages()
    .filter((page) => page.id !== currentPageId && fold(page.title).includes(needle))
    .sort((a, b) => {
      const aStarts = fold(a.title).startsWith(needle) ? 0 : 1;
      const bStarts = fold(b.title).startsWith(needle) ? 0 : 1;
      return aStarts - bStarts || a.title.localeCompare(b.title);
    })
    .slice(0, MAX_ITEMS);

  const items: DefaultReactSuggestionItem[] = pages.map((page) => ({
    title: page.title || t("untitledPage"),
    group: t("mentionGroupPages"),
    icon: <PageGlyph icon={page.icon} />,
    onItemClick: () => insertLink(page.id, page.title),
  }));

  const exact = linkablePages().some((page) => fold(page.title) === needle);
  if (query && !exact) {
    items.push({
      title: format("mentionCreate", { title: query }),
      subtext: t("mentionCreateSubtext"),
      group: t("mentionGroupNew"),
      icon: <PlusIcon />,
      onItemClick: () => {
        void createPage(query).then((id) => {
          if (id !== null) insertLink(id, query);
        });
      },
    });
  }
  return items;
}
