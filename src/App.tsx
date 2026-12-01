import { useCallback, useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import {
  createPage,
  deletePage,
  getPage,
  listPages,
  movePage,
  renamePage,
  type Page,
  type PageSummary,
} from "./api/pages";
import { autosaver } from "./editor/autosave";
import { PageEditor } from "./editor/PageEditor";
import { format, t } from "./i18n";
import { translateError } from "./i18n/errors";
import { SearchDialog } from "./search/SearchDialog";
import { Sidebar } from "./sidebar/Sidebar";
import { buildChildrenMap, collectSubtreeIds, type ParentId } from "./sidebar/tree";
import "./App.css";

function App() {
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [openPage, setOpenPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const showError = useCallback((err: unknown) => {
    console.error(err);
    setError(translateError(err));
  }, []);

  const reloadPages = useCallback(() => {
    listPages().then(setPages).catch(showError);
  }, [showError]);

  useEffect(reloadPages, [reloadPages]);

  useEffect(
    () =>
      autosaver.onError((err) => {
        console.error(err);
        setError(t("errorSaveFailed"));
      }),
    [],
  );

  // Ctrl/Cmd+K toggles search. Capture phase, so the editor never sees it.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        event.stopPropagation();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, []);

  const closeSearch = useCallback(() => setSearchOpen(false), []);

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

  const handleCreatePage = async (parentId: ParentId) => {
    try {
      const { id, title, icon, position } = await createPage(parentId, "");
      setPages((current) => [...current, { id, parentId, title, icon, position }]);
      setSelectedId(id);
    } catch (err) {
      showError(err);
    }
  };

  const handleRenamePage = async (id: number, title: string) => {
    setPages((current) => current.map((p) => (p.id === id ? { ...p, title } : p)));
    // The open page saves its title through the editor's autosave.
    if (id === openPage?.id) return;
    try {
      await autosaver.flush(id);
      await renamePage(id, title);
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  const handleMovePage = async (id: number, parentId: ParentId, position: number) => {
    setPages((current) => current.map((p) => (p.id === id ? { ...p, parentId, position } : p)));
    try {
      await movePage(id, parentId, position);
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  const handleDeletePage = async (id: number) => {
    const page = pages.find((p) => p.id === id);
    if (!page) return;
    if (!window.confirm(format("confirmDelete", { title: page.title || t("untitledPage") }))) {
      return;
    }
    const removed = new Set(collectSubtreeIds(buildChildrenMap(pages), id));
    // Drop pending edits first, so leaving the deleted page does not try to save it.
    for (const removedId of removed) autosaver.discard(removedId);
    if (selectedId !== null && removed.has(selectedId)) setSelectedId(null);
    try {
      await deletePage(id);
      setPages((current) => current.filter((p) => !removed.has(p.id)));
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  const handleTitleChange = useCallback((id: number, title: string) => {
    setPages((current) => current.map((p) => (p.id === id ? { ...p, title } : p)));
  }, []);

  return (
    <div className="app">
      <Sidebar
        pages={pages}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onCreate={handleCreatePage}
        onRename={handleRenamePage}
        onDelete={handleDeletePage}
        onMove={handleMovePage}
        onSearch={() => setSearchOpen(true)}
      />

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

      {searchOpen && (
        <SearchDialog onSelect={setSelectedId} onClose={closeSearch} onError={showError} />
      )}
    </div>
  );
}

export default App;
