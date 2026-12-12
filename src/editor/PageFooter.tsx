import { useEffect, useState } from "react";

import { listBacklinks, type Backlink } from "../api/pages";
import { format, locale, t } from "../i18n";
import { PageGlyph } from "../sidebar/PageGlyph";
import { readingMinutes } from "./pageStats";

interface PageFooterProps {
  pageId: number;
  words: number;
  onOpenPage: (id: number) => void;
}

/** The end of a page: the pages that link to it, then its word count. */
export function PageFooter({ pageId, words, onOpenPage }: PageFooterProps) {
  const [backlinks, setBacklinks] = useState<Backlink[]>([]);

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

  if (backlinks.length === 0 && words === 0) return null;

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
    </footer>
  );
}
