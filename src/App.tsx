import { useCallback, useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { createPage, getPage, listPages, type Page, type PageSummary } from "./api/pages";
import { autosaver } from "./editor/autosave";
import { PageEditor } from "./editor/PageEditor";
import { t } from "./i18n";
import { translateError } from "./i18n/errors";
import "./App.css";

function App() {
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [openPage, setOpenPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showError = useCallback((err: unknown) => {
    console.error(err);
    setError(translateError(err));
  }, []);

  useEffect(() => {
    listPages().then(setPages).catch(showError);
  }, [showError]);

  useEffect(
    () =>
      autosaver.onError((err) => {
        console.error(err);
        setError(t("errorSaveFailed"));
      }),
    [],
  );

  // Write pending edits before the window closes.
  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      const saved = await autosaver.flushAll();
      if (!saved && !window.confirm(t("confirmCloseUnsaved"))) {
        event.preventDefault();
      }
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  // Load the selected page only after its pending edits are written, so quickly
  // leaving and returning to a page never shows stale content.
  useEffect(() => {
    setOpenPage(null);
    if (selectedId === null) return;
    let cancelled = false;
    (async () => {
      await autosaver.flush(selectedId);
      const page = await getPage(selectedId);
      if (!cancelled) setOpenPage(page);
    })().catch((err: unknown) => {
      if (!cancelled) showError(err);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId, showError]);

  const handleCreatePage = async () => {
    try {
      const page = await createPage(null, "");
      setPages((current) => [...current, page]);
      setSelectedId(page.id);
    } catch (err) {
      showError(err);
    }
  };

  const handleTitleChange = useCallback((id: number, title: string) => {
    setPages((current) => current.map((p) => (p.id === id ? { ...p, title } : p)));
  }, []);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-header">
          <span className="sidebar-heading">{t("pagesHeading")}</span>
          <button type="button" onClick={handleCreatePage}>
            {t("newPage")}
          </button>
        </div>
        <ul className="page-list">
          {pages.map((page) => (
            <li key={page.id}>
              <button
                type="button"
                className={page.id === selectedId ? "page-link selected" : "page-link"}
                onClick={() => setSelectedId(page.id)}
              >
                {page.title || t("untitledPage")}
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <main className="content">
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>
              {t("dismiss")}
            </button>
          </div>
        )}
        {openPage ? (
          <PageEditor
            key={openPage.id}
            page={openPage}
            title={pages.find((p) => p.id === openPage.id)?.title ?? openPage.title}
            onTitleChange={handleTitleChange}
          />
        ) : (
          <div className="empty-state">
            {selectedId === null ? (
              <>
                <h1>{t("appName")}</h1>
                <p>{t("noPageSelected")}</p>
              </>
            ) : (
              <p>{t("loadingPage")}</p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
