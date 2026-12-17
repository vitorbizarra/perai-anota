import { useEffect, useState } from "react";

import { listBacklinks, type Backlink } from "../api/pages";
import { useAppearance } from "../appearance";
import { format, locale, t } from "../i18n";
import type { PageSummary } from "../api/pages";
import { ArrowLeftIcon, ArrowRightIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import { readingMinutes } from "./pageStats";

interface PageFooterProps {
  pageId: number;
  words: number;
  onOpenPage: (id: number) => void;
  /** The pages before and after this one in the sidebar's order, if any. */
  previousPage?: PageSummary;
  nextPage?: PageSummary;
}

/**
 * The end of a page: the pages that link to it, its word count, then buttons
 * to the previous and next pages.
 */
export function PageFooter({ pageId, words: allWords, onOpenPage, previousPage, nextPage }: PageFooterProps) {
  const [backlinks, setBacklinks] = useState<Backlink[]>([]);
  // Hiding the word count in Settings › Layout hides the reading time with it.
  const words = useAppearance().pageStats ? allWords : 0;

  // Read when the page opens: links from other pages only change while
  // those pages are open.
  useEffect(() => {
    let cancelled = false;
    listBacklinks(pageId)
      .then((found) => !cancelled && setBacklinks(found))
      .catch((err: unknown) => console.error("Failed to load backlinks", err));
    return () => {
      cancelled = true;
    };
  }, [pageId]);

  if (backlinks.length === 0 && words === 0 && !previousPage && !nextPage) return null;

  return (
    <footer className="page-footer">
      {backlinks.length > 0 && (
        <section className="page-backlinks" aria-label={t("backlinksTitle")}>
          <h2 className="page-backlinks-title">
            {t("backlinksTitle")}
            <span className="page-backlinks-count">{backlinks.length}</span>
          </h2>
          <ul>
            {backlinks.map((page) => (
              <li key={page.id}>
                <button type="button" className="page-backlink" onClick={() => onOpenPage(page.id)}>
                  <PageGlyph icon={page.icon} />
                  <span>{page.title || t("untitledPage")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {words > 0 && (
        <p className="page-stats">
          {format(words === 1 ? "pageWordsOne" : "pageWords", { count: words.toLocaleString(locale()) })}
          {" · "}
          {format("pageReadingTime", { minutes: String(readingMinutes(words)) })}
        </p>
      )}
      {(previousPage || nextPage) && (
        <nav className="page-sequence" aria-label={t("pageSequence")}>
          {previousPage && (
            <button type="button" className="page-sequence-link" onClick={() => onOpenPage(previousPage.id)}>
              <span className="page-sequence-label">
                <ArrowLeftIcon />
                {t("previousPage")}
              </span>
              <span className="page-sequence-title">
                <PageGlyph icon={previousPage.icon} />
                <span>{previousPage.title || t("untitledPage")}</span>
              </span>
            </button>
          )}
          {nextPage && (
            <button type="button" className="page-sequence-link next" onClick={() => onOpenPage(nextPage.id)}>
              <span className="page-sequence-label">
                {t("nextPage")}
                <ArrowRightIcon />
              </span>
              <span className="page-sequence-title">
                <PageGlyph icon={nextPage.icon} />
                <span>{nextPage.title || t("untitledPage")}</span>
              </span>
            </button>
          )}
        </nav>
      )}
    </footer>
  );
}
