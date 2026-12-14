import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import {
  createPage,
  getPage,
  listPages,
  movePage,
  movePageTo,
  renamePage,
  savePage,
  setPageCover,
  setPageFavorite,
  setPageFullWidth,
  setPageIcon,
  type Page,
  type PageSummary,
} from "./api/pages";
import {
  createLabel,
  deleteLabel,
  listLabels,
  setPageLabels,
  updateLabel,
  type Label,
} from "./api/labels";
import { onAutoBackup } from "./api/autoBackup";
import {
  cachedBackgroundSettings,
  getBackgroundSettings,
  onBackgroundSettings,
  quitApp,
  setInboxPage,
  setTrayLabels,
} from "./api/background";
import { showTrayHintOnce } from "./trayHint";
import { backupDatabase, exportAllMarkdown, exportPageMarkdown } from "./api/exports";
import { formatRecentTime, formatShortDate, formatTrashDate } from "./dateFormats";
import {
  importMarkdownFiles,
  importMarkdownFolder,
  importMarkdownText,
  importNotionExport,
  importObsidianVault,
  type ImportResult,
} from "./api/imports";
import { ImportSummaryDialog } from "./import/ImportSummaryDialog";
import { deleteFromTrash, restorePage, trashPage } from "./api/trash";
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  setWorkspaceFavorite,
  updateWorkspace,
  type Workspace,
} from "./api/workspaces";
import { autosaver } from "./editor/autosave";
import { recentVisits, recordVisit } from "./recentPages";
import { extractPlainText } from "./editor/plainText";
import type { PageTemplate } from "./templates/pageTemplates";
import { PageEditor } from "./editor/PageEditor";
import type { LabelActions, LabelEditActions } from "./editor/PageLabels";
import { HomeScreen } from "./home/HomeScreen";
import { CalendarView } from "./calendar/CalendarView";
import { useEventReminders } from "./calendar/reminders";
import { PageMenu } from "./editor/PageMenu";
import {
  setCreatePageHandler,
  setLinkedPages,
  setOpenPageHandler,
  setRestorePageHandler,
} from "./editor/pageLinks";
import { pageToMarkdown } from "./export/markdown";
import { format, t, useLanguage, type MessageKey } from "./i18n";
import { translateError } from "./i18n/errors";
import { SearchDialog } from "./search/SearchDialog";
import { SettingsDialog } from "./settings/SettingsDialog";
import { ArrowRightIcon, CloseIcon, CopyIcon, DownloadIcon, FileTextIcon, FocusIcon, FullWidthIcon, GearIcon, HistoryIcon, InboxIcon, PanelLeftIcon, RestoreIcon, StarIcon, TrashIcon, UndoIcon, UploadIcon } from "./sidebar/icons";
import { TrashDialog } from "./trash/TrashDialog";
import { HistoryDialog } from "./history/HistoryDialog";
import { CrashNotice, ErrorBoundary } from "./ui/ErrorBoundary";
import { hideSplash } from "./splash";
import { Tour } from "./tour/Tour";
import { Updates } from "./updates/UpdateDialogs";
import { setUpdateDialogOpen } from "./updates/updates";
import { markTourSeen, tourSeen } from "./tour/tourState";
import { tourSteps } from "./tour/tourSteps";
import { MoveToDialog } from "./sidebar/MoveToDialog";
import { FOCUS_SHORTCUT_LABEL, SEARCH_SHORTCUT_LABEL, Sidebar, SIDEBAR_SHORTCUT_LABEL } from "./sidebar/Sidebar";
import { SidebarResizer, useSidebarWidth } from "./sidebar/SidebarResizer";
import { WorkspaceSwitcher, workspaceLabel, type WorkspaceFields } from "./sidebar/WorkspaceSwitcher";
import { buildChildrenMap, collectSubtreeIds, type ParentId } from "./sidebar/tree";
import { acknowledgeClose, dataVersion } from "./api/app";
import { cleanUpUnusedMedia, saveMedia } from "./api/media";
import { printWithTitle } from "./print";
import { useTheme } from "./theme";
import { useConfirm } from "./ui/confirm";
import { isImageIcon } from "./ui/IconContent";
import { Toast, type Notice } from "./ui/Toast";
import "./App.css";

/** How often to check for edits made outside the app (e.g. by the MCP server). */
const EXTERNAL_CHANGES_POLL_MS = 1500;
const SIDEBAR_COLLAPSED_KEY = "perai-anota.sidebar.collapsed";
const WORKSPACE_KEY = "perai-anota.workspace";

/** Deletes a replaced icon or cover image's file, unless something else still uses it. */
function releaseImage(previous: string | null | undefined, next: string | null): void {
  if (!isImageIcon(previous) || previous === next) return;
  cleanUpUnusedMedia([previous]).catch((err: unknown) => console.error("Media cleanup failed", err));
}

/** The block that shows a dropped file: an image, video or audio player, or a file link. */
function fileBlockType(file: File): "image" | "video" | "audio" | "file" {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  return "file";
}

function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<number | null>(null);
  const [pages, setPages] = useState<PageSummary[]>([]);
  /** The current workspace's labels. */
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [historySlot, setHistorySlot] = useState<HTMLDivElement | null>(null);
  const [openPage, setOpenPage] = useState<Page | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  /** What the last import of a folder, Notion export or vault brought, while shown. */
  const [importSummary, setImportSummary] = useState<ImportResult | null>(null);
  /** The page whose version history is open, if any. */
  const [historyPageId, setHistoryPageId] = useState<number | null>(null);
  /** The page quick notes go to, for the page menu's switch. */
  const [inboxPageId, setInboxPageId] = useState<number | null>(null);
  /** The calendar shows in the editor area while no page is open. */
  const [calendarOpen, setCalendarOpen] = useState(false);
  /** The day the calendar opens on, when it was opened on one (e.g. from the start screen). */
  const [calendarDay, setCalendarDay] = useState<string | null>(null);
  // The tour opens by itself on the first launch; Settings › About starts it again.
  const [tourOpen, setTourOpen] = useState(() => !tourSeen());
  const closeTour = useCallback(() => {
    markTourSeen();
    setTourOpen(false);
  }, []);
  /** A page opened from the trash, shown read-only until restored or deleted. */
  const [trashedPage, setTrashedPage] = useState<Page | null>(null);
  /** Page being moved with the "move to" picker. */
  const [moveTargetId, setMoveTargetId] = useState<number | null>(null);
  const currentWorkspace = workspaces.find((w) => w.id === workspaceId);
  // Undefined until the workspaces load, so the startup theme stays meanwhile.
  const theme = useTheme(currentWorkspace ? currentWorkspace.theme : undefined);
  const confirm = useConfirm();
  // Re-render the whole app when the UI language changes.
  const language = useLanguage();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true",
  );
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  /**
   * Focus mode: only the open page's text, centered, without the sidebar or
   * the page toolbar. Lasts until turned off or no page is open.
   */
  const [focusMode, setFocusMode] = useState(false);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const showError = useCallback((err: unknown) => {
    console.error(err);
    setNotice({ kind: "error", text: translateError(err) });
  }, []);

  // Warn once when scheduled backups start failing, not at every retry.
  useEffect(() => {
    let failing = false;
    const unlisten = onAutoBackup((state) => {
      if (state.lastError && !failing) {
        setNotice({
          kind: "error",
          text: format("autoBackupFailedNotice", { reason: translateError(state.lastError) }),
        });
      }
      failing = state.lastError !== null;
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  // Load workspaces and reopen the last used one (or the first).
  useEffect(() => {
    listWorkspaces()
      .then((found) => {
        setWorkspaces(found);
        const stored = Number(localStorage.getItem(WORKSPACE_KEY));
        setWorkspaceId(found.some((w) => w.id === stored) ? stored : (found[0]?.id ?? null));
      })
      .catch(showError)
      // The loading screen stays until there is a workspace to show, or an error to read.
      .finally(() => requestAnimationFrame(hideSplash));
  }, [showError]);

  useEffect(() => {
    if (workspaceId !== null) localStorage.setItem(WORKSPACE_KEY, String(workspaceId));
  }, [workspaceId]);

  const reloadPages = useCallback(() => {
    if (workspaceId === null) return;
    listPages(workspaceId).then(setPages).catch(showError);
  }, [workspaceId, showError]);

  useEffect(reloadPages, [reloadPages]);

  const reloadLabels = useCallback(() => {
    if (workspaceId === null) return;
    listLabels(workspaceId).then(setLabels).catch(showError);
  }, [workspaceId, showError]);

  useEffect(reloadLabels, [reloadLabels]);

  // Links to other pages show their current title and open them when clicked.
  useEffect(() => setLinkedPages(pages), [pages]);
  useEffect(() => setOpenPageHandler(setSelectedId), []);

  // Follow edits made by another process, such as an AI assistant through the
  // MCP server: refresh the tree, and the open page unless it has unsaved edits.
  const [editorRevision, setEditorRevision] = useState(0);
  /** Counts edits made by another process, so the calendar reloads its events. */
  const [externalRevision, setExternalRevision] = useState(0);
  // Reminders of the events of every workspace, while the app is open.
  useEventReminders(
    workspaces.map((workspace) => workspace.id),
    externalRevision,
  );
  const openPageRef = useRef(openPage);
  openPageRef.current = openPage;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  useEffect(() => {
    const refresh = async () => {
      setExternalRevision((revision) => revision + 1);
      reloadPages();
      reloadLabels();
      listWorkspaces().then(setWorkspaces).catch(showError);
      const current = openPageRef.current;
      if (!current || autosaver.hasPending(current.id)) return;
      const fresh = await getPage(current.id);
      if (fresh.deletedAt !== null) {
        setSelectedId(null);
        return;
      }
      // Our own saves also change the page; only remount the editor when the
      // stored content differs from what this app last wrote or loaded.
      const known = autosaver.lastWrittenContent(current.id) ?? current.content;
      if (fresh.content !== known) {
        autosaver.rememberContent(fresh.id, fresh.content);
        setOpenPage(fresh);
        setEditorRevision((revision) => revision + 1);
      }
    };
    let lastVersion: number | null = null;
    const timer = setInterval(() => {
      dataVersion()
        .then(async (version) => {
          const changed = lastVersion !== null && version !== lastVersion;
          lastVersion = version;
          if (changed) await refresh();
        })
        .catch(() => {
          // The page may have been deleted meanwhile; the next tick retries.
        });
    }, EXTERNAL_CHANGES_POLL_MS);
    // A quick note goes through this app's own connection, which the data
    // version does not count: the quick capture window says so instead.
    const unlisten = listen<number>("pages-changed", () => {
      getBackgroundSettings().catch(() => {});
      refresh().catch(() => {});
    });
    return () => {
      clearInterval(timer);
      void unlisten.then((stop) => stop());
    };
  }, [reloadPages, reloadLabels, showError]);

  // Running in the background: the tray menu in the app's language, quitting
  // from the tray, and opening a page asked for by the quick capture window.
  useEffect(() => {
    setTrayLabels({ open: t("trayOpen"), capture: t("trayCapture"), quit: t("trayQuit") }).catch(
      (error: unknown) => console.error("Failed to set the tray menu", error),
    );
  }, [language]);

  useEffect(() => {
    const stopSettings = onBackgroundSettings((settings) => setInboxPageId(settings.inboxPageId));
    getBackgroundSettings().catch((error: unknown) => console.error("Failed to read background settings", error));
    const unlistenQuit = listen("quit-requested", () => {
      void autosaver.flushAll().finally(() => void quitApp());
    });
    const unlistenOpen = listen<number>("open-page", (event) => {
      void openPageAnywhereRef.current(event.payload);
    });
    return () => {
      stopSettings();
      void unlistenQuit.then((stop) => stop());
      void unlistenOpen.then((stop) => stop());
    };
  }, []);

  useEffect(
    () =>
      autosaver.onError((err) => {
        console.error(err);
        setNotice({ kind: "error", text: t("errorSaveFailed") });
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
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === "\\") {
        event.preventDefault();
        event.stopPropagation();
        setSidebarCollapsed((collapsed) => !collapsed);
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "f"
      ) {
        event.preventDefault();
        event.stopPropagation();
        setFocusMode((on) => !on);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, []);

  // Focus mode belongs to pages: going home or to the calendar ends it.
  useEffect(() => {
    if (selectedId === null) setFocusMode(false);
  }, [selectedId]);

  const focused = focusMode && openPage !== null && trashedPage === null;

  // Esc also leaves focus mode, when nothing else on screen takes it (a menu,
  // a dialog, the find bar...).
  useEffect(() => {
    if (!focused) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const busyElsewhere = document.querySelector(
        "[role='dialog'], [role='menu'], [role='listbox'], .bn-suggestion-menu, .find-bar, .bn-toolbar",
      );
      if (busyElsewhere) return;
      setFocusMode(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focused]);

  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeTrash = useCallback(() => setTrashOpen(false), []);
  const closeHistory = useCallback(() => setHistoryPageId(null), []);
  const closeMoveTo = useCallback(() => setMoveTargetId(null), []);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const closeImportSummary = useCallback(() => setImportSummary(null), []);

  // Write pending edits before the window closes.
  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      const saved = await autosaver.flushAll();
      // Answer before asking anything, since the user may take a while.
      void acknowledgeClose();
      // Kept running in the tray: hide instead. Edits not saved stay in memory
      // and are retried, so there is nothing to ask.
      if (cachedBackgroundSettings()?.closeToTray) {
        event.preventDefault();
        await getCurrentWindow().hide();
        showTrayHintOnce();
        return;
      }
      if (
        !saved &&
        !(await confirm({
          title: t("confirmCloseTitle"),
          description: t("confirmCloseUnsaved"),
          confirmLabel: t("closeAnyway"),
          confirmIcon: <CloseIcon />,
          tone: "danger",
        }))
      ) {
        event.preventDefault();
      }
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [confirm]);

  // Load the selected page only after its pending edits are written, so quickly
  // leaving and returning to a page never shows stale content. Also reloads on a
  // language change, which recreates the editor with the new BlockNote locale.
  useEffect(() => {
    setOpenPage(null);
    if (selectedId === null) return;
    setTrashedPage(null);
    setCalendarOpen(false);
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
  }, [selectedId, language, showError]);

  /** Creates an empty page and resolves to its id, or null when it failed. */
  const addPage = async (parentId: ParentId, newTitle = ""): Promise<number | null> => {
    if (workspaceId === null) return null;
    try {
      const { id, title, icon, position } = await createPage(workspaceId, parentId, newTitle);
      setPages((current) => [...current, { id, parentId, title, icon, position, favorite: false, labels: [] }]);
      return id;
    } catch (err) {
      showError(err);
      return null;
    }
  };

  // A click on a `[[Title]]` link to a page that does not exist yet creates
  // it at the top level, as other apps do.
  useEffect(() => setCreatePageHandler((title) => addPage(null, title)));

  // Remember opened pages for the start screen's "Recent" section.
  useEffect(() => {
    if (workspaceId !== null && selectedId !== null) recordVisit(workspaceId, selectedId);
  }, [workspaceId, selectedId]);

  const handleCreatePage = async (parentId: ParentId) => {
    const id = await addPage(parentId);
    if (id !== null) setSelectedId(id);
  };

  /** Creates a page at the root from a template and opens it. */
  const handleUseTemplate = async (template: PageTemplate) => {
    if (workspaceId === null) return;
    const { title, blocks } = template.build();
    try {
      const page = await createPage(workspaceId, null, title);
      await savePage(page.id, title, JSON.stringify(blocks), extractPlainText(blocks));
      await setPageIcon(page.id, template.icon);
      setPages((current) => [
        ...current,
        { id: page.id, parentId: null, title, icon: template.icon, position: page.position, favorite: false, labels: [] },
      ]);
      setSelectedId(page.id);
    } catch (err) {
      showError(err);
      reloadPages();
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

  const handleRestorePage = useCallback(
    async (id: number) => {
      try {
        await restorePage(id);
        reloadPages();
        setNotice({ kind: "info", text: t("pageRestored") });
      } catch (err) {
        showError(err);
      }
    },
    [reloadPages, showError],
  );

  /** Shows a page of the trash in the editor area, read-only. */
  const handleOpenTrashedPage = useCallback(
    async (id: number) => {
      try {
        const page = await getPage(id);
        setSelectedId(null);
        setCalendarOpen(false);
        setTrashedPage(page);
        setTrashOpen(false);
      } catch (err) {
        showError(err);
      }
    },
    [showError],
  );

  /** Restores the page opened from the trash and opens it for editing. */
  const handleRestoreTrashedPage = async (id: number) => {
    try {
      await restorePage(id);
      reloadPages();
      setTrashedPage(null);
      setSelectedId(id);
      setNotice({ kind: "info", text: t("pageRestored") });
    } catch (err) {
      showError(err);
    }
  };

  const handleDeleteTrashedPage = async (page: Page) => {
    const confirmed = await confirm({
      title: t("deleteForeverTitle"),
      description: format("deleteForeverDescription", { title: page.title || t("untitledPage") }),
      confirmLabel: t("delete"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await deleteFromTrash(page.id);
      setTrashedPage(null);
      setNotice({ kind: "info", text: t("pageDeletedForever") });
    } catch (err) {
      showError(err);
    }
  };

  // A link to a trashed page offers to restore it.
  useEffect(() => setRestorePageHandler((id) => void handleRestorePage(id)), [handleRestorePage]);

  /** Moves a page and its subpages to the trash, offering to undo. */
  const handleTrashPage = async (id: number) => {
    const page = pages.find((p) => p.id === id);
    if (!page) return;
    const removed = new Set(collectSubtreeIds(buildChildrenMap(pages), id));
    const title = page.title || t("untitledPage");
    const subpages = removed.size - 1;
    const confirmed = await confirm({
      title: t("confirmTrashTitle"),
      description:
        subpages === 0
          ? format("confirmTrash", { title })
          : format(subpages === 1 ? "confirmTrashWithSubpage" : "confirmTrashWithSubpages", {
              title,
              count: String(subpages),
            }),
      confirmLabel: t("confirmTrashAction"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (!confirmed) return;
    // Trashed pages keep their content, so write pending edits before trashing.
    await Promise.all([...removed].map((removedId) => autosaver.flush(removedId)));
    if (selectedId !== null && removed.has(selectedId)) setSelectedId(null);
    try {
      await trashPage(id);
      setPages((current) => current.filter((p) => !removed.has(p.id)));
      setNotice({
        kind: "info",
        text: format("pageTrashed", { title: page.title || t("untitledPage") }),
        action: {
          label: t("undo"),
          icon: <UndoIcon />,
          onAction: () => void handleRestorePage(id),
        },
      });
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  /** Moves a page with its subpages under another page or workspace root. */
  const handleMovePageTo = async (id: number, targetWorkspaceId: number, parentId: ParentId) => {
    const page = pages.find((p) => p.id === id);
    if (!page || workspaceId === null) return;
    const moved = new Set(collectSubtreeIds(buildChildrenMap(pages), id));
    await Promise.all([...moved].map((movedId) => autosaver.flush(movedId)));
    const title = page.title || t("untitledPage");
    try {
      await movePageTo(id, targetWorkspaceId, parentId);
      if (targetWorkspaceId === workspaceId) {
        reloadPages();
        setNotice({ kind: "info", text: format("pageMoved", { title }) });
        return;
      }
      // The page left this workspace: drop it from the tree and offer to follow it.
      if (selectedId !== null && moved.has(selectedId)) setSelectedId(null);
      setPages((current) => current.filter((p) => !moved.has(p.id)));
      // Labels a move brought here go away once their last page leaves.
      reloadLabels();
      const target = workspaces.find((w) => w.id === targetWorkspaceId);
      setNotice({
        kind: "info",
        text: format("pageMovedToWorkspace", { title, workspace: workspaceLabel(target) }),
        action: {
          label: t("goToPage"),
          icon: <ArrowRightIcon />,
          onAction: () => {
            void switchWorkspace(targetWorkspaceId).then(() => setSelectedId(id));
          },
        },
      });
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  /** Saves pending edits, closes the open page and shows another workspace. */
  const switchWorkspace = async (id: number) => {
    if (id === workspaceId) return;
    await autosaver.flushAll();
    setSelectedId(null);
    setTrashedPage(null);
    setPages([]);
    setWorkspaceId(id);
  };

  /**
   * Files dropped on the sidebar: a Markdown file becomes a page with its
   * text, any other file a page holding it (an image, video or audio shows
   * as such), titled with the file's name. Opens the last page made.
   */
  const handleDropFiles = async (files: File[], parentId: number | null) => {
    if (workspaceId === null || files.length === 0) return;
    let lastId: number | null = null;
    let made = 0;
    for (const file of files) {
      try {
        if (/\.(md|markdown)$/i.test(file.name)) {
          const result = await importMarkdownText(workspaceId, parentId, file.name, await file.text());
          lastId = result.firstId ?? lastId;
        } else {
          const url = await saveMedia(file);
          const title = file.name.replace(/\.[^.]+$/, "") || file.name;
          const page = await createPage(workspaceId, parentId, title);
          const block = { type: fileBlockType(file), props: { url, name: file.name } };
          await savePage(page.id, title, JSON.stringify([block]), file.name);
          lastId = page.id;
        }
        made++;
      } catch (err) {
        showError(err);
      }
    }
    reloadPages();
    if (lastId !== null) setSelectedId(lastId);
    if (made > 1) setNotice({ kind: "info", text: format("filesDropped", { count: String(made) }) });
  };

  /** Opens a page of any workspace, switching to its workspace if needed. */
  const openPageAnywhere = async (id: number) => {
    try {
      const page = await getPage(id);
      if (page.deletedAt !== null) return;
      if (page.workspaceId !== workspaceId) await switchWorkspace(page.workspaceId);
      setSelectedId(id);
    } catch (err) {
      showError(err);
    }
  };
  const openPageAnywhereRef = useRef(openPageAnywhere);
  openPageAnywhereRef.current = openPageAnywhere;

  const handleCreateWorkspace = async (fields: WorkspaceFields) => {
    try {
      const created = await createWorkspace(fields.name);
      const workspace = { ...created, ...fields };
      if (fields.icon || fields.color || fields.theme) await updateWorkspace(created.id, fields);
      setWorkspaces((current) => [...current, workspace]);
      await switchWorkspace(workspace.id);
    } catch (err) {
      showError(err);
    }
  };

  const handleUpdateWorkspace = async (id: number, fields: WorkspaceFields) => {
    const previous = workspaces;
    setWorkspaces((current) => current.map((w) => (w.id === id ? { ...w, ...fields } : w)));
    try {
      await updateWorkspace(id, fields);
      releaseImage(previous.find((w) => w.id === id)?.icon, fields.icon);
    } catch (err) {
      setWorkspaces(previous);
      showError(err);
    }
  };

  const handleToggleWorkspaceFavorite = async (id: number, favorite: boolean) => {
    const previous = workspaces;
    setWorkspaces((current) => current.map((w) => (w.id === id ? { ...w, favorite } : w)));
    try {
      await setWorkspaceFavorite(id, favorite);
    } catch (err) {
      setWorkspaces(previous);
      showError(err);
    }
  };

  const handleDeleteWorkspace = async (id: number) => {
    const workspace = workspaces.find((w) => w.id === id);
    const remaining = workspaces.filter((w) => w.id !== id);
    if (!workspace || remaining.length === 0) return;
    const confirmed = await confirm({
      title: t("confirmDeleteWorkspaceTitle"),
      description: format("confirmDeleteWorkspace", { name: workspaceLabel(workspace) }),
      confirmLabel: t("delete"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (!confirmed) return;
    if (id === workspaceId) {
      // Drop pending edits of pages that are about to disappear.
      for (const page of pages) autosaver.discard(page.id);
      setSelectedId(null);
      setPages([]);
      setWorkspaceId(remaining[0].id);
    }
    try {
      await deleteWorkspace(id);
      setWorkspaces(remaining);
    } catch (err) {
      showError(err);
    }
  };

  /** Runs an export or backup, one at a time, reporting where it was saved. */
  const runFileTask = async (task: () => Promise<string | null>, successKey: MessageKey) => {
    if (busy) return;
    setBusy(true);
    try {
      const path = await task();
      if (path) setNotice({ kind: "info", text: format(successKey, { path }) });
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  /** Names of labels by id, for the front matter of exported files. */
  const labelNames = (ids: readonly number[]) =>
    ids.flatMap((id) => labels.find((label) => label.id === id)?.name ?? []);

  const handleExportPage = () =>
    runFileTask(async () => {
      if (selectedId === null) return null;
      await autosaver.flush(selectedId);
      const page = await getPage(selectedId);
      return exportPageMarkdown(
        t("exportPageDialogTitle"),
        page.title,
        t("untitledPage"),
        pageToMarkdown(page.title, page.content, page.icon, labelNames(page.labels)),
      );
    }, "exportPageDone");

  const handleCopyMarkdown = async () => {
    if (selectedId === null) return;
    try {
      await autosaver.flush(selectedId);
      const page = await getPage(selectedId);
      await navigator.clipboard.writeText(pageToMarkdown(page.title, page.content, page.icon));
      setNotice({ kind: "info", text: t("copyMarkdownDone") });
    } catch (err) {
      showError(err);
    }
  };

  const handleCoverChange = useCallback(
    async (id: number, cover: string | null, coverPosition: number) => {
      const previous = openPageRef.current;
      if (previous?.id !== id) return;
      setOpenPage({ ...previous, cover, coverPosition });
      try {
        await setPageCover(id, cover, coverPosition);
        releaseImage(previous.cover, cover);
      } catch (err) {
        setOpenPage((current) => (current?.id === id ? { ...current, cover: previous.cover } : current));
        showError(err);
      }
    },
    [showError],
  );

  // Labels: the open page's own, and the workspace's set, which the label
  // picker edits too.
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  /** Renames, recolors or deletes a workspace label, from a page or the sidebar. */
  const labelEditing = useMemo<LabelEditActions>(
    () => ({
      onUpdate: async (id, name, color) => {
        try {
          await updateLabel(id, name, color);
          setLabels((current) => current.map((l) => (l.id === id ? { ...l, name, color } : l)));
          return true;
        } catch (err) {
          showError(err);
          return false;
        }
      },
      onDelete: async (label) => {
        const confirmed = await confirm({
          title: t("confirmDeleteLabelTitle"),
          description: format("confirmDeleteLabel", { name: label.name }),
          confirmLabel: t("delete"),
          confirmIcon: <TrashIcon />,
          tone: "danger",
        });
        if (!confirmed) return false;
        try {
          await deleteLabel(label.id);
          setLabels((current) => current.filter((l) => l.id !== label.id));
          setPages((current) =>
            current.map((p) =>
              p.labels.includes(label.id)
                ? { ...p, labels: p.labels.filter((id) => id !== label.id) }
                : p,
            ),
          );
          return true;
        } catch (err) {
          showError(err);
          return false;
        }
      },
    }),
    [confirm, showError],
  );
  const labelActions = useCallback(
    (pageId: number): LabelActions => ({
      onChange: (labelIds) => {
        // Kept in the workspace's order, as the database lists them.
        const order = new Map(labelsRef.current.map((label, index) => [label.id, index]));
        const position = (id: number) => order.get(id) ?? Number.MAX_SAFE_INTEGER;
        const sorted = [...labelIds].sort((a, b) => position(a) - position(b));
        setPages((current) => current.map((p) => (p.id === pageId ? { ...p, labels: sorted } : p)));
        setPageLabels(pageId, sorted).catch((err: unknown) => {
          showError(err);
          reloadPages();
        });
      },
      onCreate: async (name, color) => {
        if (workspaceId === null) return null;
        try {
          const label = await createLabel(workspaceId, name, color);
          setLabels((current) => [...current, label]);
          labelsRef.current = [...labelsRef.current, label];
          return label;
        } catch (err) {
          showError(err);
          return null;
        }
      },
      ...labelEditing,
    }),
    [workspaceId, labelEditing, showError, reloadPages],
  );

  const handleToggleFavorite = useCallback(
    async (id: number, favorite: boolean) => {
      setPages((current) => current.map((p) => (p.id === id ? { ...p, favorite } : p)));
      try {
        await setPageFavorite(id, favorite);
      } catch (err) {
        showError(err);
        reloadPages();
      }
    },
    [showError, reloadPages],
  );

  const handleToggleFullWidth = async () => {
    if (!openPage) return;
    const fullWidth = !openPage.fullWidth;
    setOpenPage({ ...openPage, fullWidth });
    try {
      await setPageFullWidth(openPage.id, fullWidth);
    } catch (err) {
      setOpenPage((current) => (current?.id === openPage.id ? { ...current, fullWidth: !fullWidth } : current));
      showError(err);
    }
  };

  /**
   * Prints the open page, so it can be saved as PDF from the system dialog.
   * The print stylesheet in App.css hides everything but the page.
   */
  const handleExportPdf = async () => {
    if (!openPage) return;
    await autosaver.flush(openPage.id);
    const page = pages.find((p) => p.id === openPage.id);
    try {
      await printWithTitle(page?.title || t("untitledPage"));
    } catch (err) {
      showError(err);
    }
  };

  /** When the open page was last edited and created, for the bottom of its menu. */
  const openPageId = openPage?.id ?? null;
  const loadPageInfo = useCallback(async () => {
    if (openPageId === null) return [];
    await autosaver.flush(openPageId);
    const page = await getPage(openPageId);
    return [
      format("pageEditedAt", { time: formatRecentTime(new Date(page.updatedAt)) }),
      format("pageCreatedAt", { date: formatShortDate(new Date(page.createdAt)) }),
    ];
  }, [openPageId]);

  /** Shows the page again after one of its versions was restored. */
  const handleVersionRestored = useCallback(async () => {
    const current = openPageRef.current;
    if (!current) return;
    try {
      const fresh = await getPage(current.id);
      autosaver.rememberContent(fresh.id, fresh.content);
      setOpenPage(fresh);
      setEditorRevision((revision) => revision + 1);
      reloadPages();
      setNotice({ kind: "info", text: t("historyRestored") });
    } catch (err) {
      showError(err);
    }
  }, [reloadPages, showError]);

  const handleExportAll = () =>
    runFileTask(async () => {
      await autosaver.flushAll();
      // Siblings in position order; Rust keeps this order inside each folder.
      const ordered = [...buildChildrenMap(pages).values()].flat();
      const full = await Promise.all(ordered.map((p) => getPage(p.id)));
      return exportAllMarkdown(
        t("exportAllDialogTitle"),
        t("untitledPage"),
        full.map((page) => ({
          id: page.id,
          parentId: page.parentId,
          title: page.title,
          markdown: pageToMarkdown(page.title, page.content, page.icon, labelNames(page.labels)),
        })),
      );
    }, "exportAllDone");

  /**
   * Imports Markdown files, a folder, a Notion export or an Obsidian vault under
   * `parentId` (or at the top level), then opens the first page imported. Files
   * get a notice; the others a summary of what came along and what did not.
   */
  const handleImport = async (
    source: "files" | "folder" | "notion" | "obsidian",
    parentId: number | null,
  ) => {
    if (busy || workspaceId === null) return;
    setBusy(true);
    try {
      let result: ImportResult | null;
      switch (source) {
        case "files":
          result = await importMarkdownFiles(t("importFilesDialogTitle"), workspaceId, parentId);
          break;
        case "folder":
          result = await importMarkdownFolder(t("importFolderDialogTitle"), workspaceId, parentId);
          break;
        case "notion":
          result = await importNotionExport(t("importNotionDialogTitle"), workspaceId, parentId);
          break;
        case "obsidian":
          result = await importObsidianVault(t("importObsidianDialogTitle"), workspaceId, parentId);
          break;
      }
      if (!result) return;
      if (result.count === 0) {
        setNotice({ kind: "info", text: t("importNothing") });
        return;
      }
      reloadPages();
      if (result.firstId !== null) setSelectedId(result.firstId);
      setSettingsOpen(false);
      if (source === "files") {
        setNotice({
          kind: "info",
          text:
            result.count === 1
              ? t("importDoneOne")
              : format("importDoneMany", { count: String(result.count) }),
        });
      } else {
        setImportSummary(result);
      }
    } catch (err) {
      showError(err);
      reloadPages();
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = () =>
    runFileTask(async () => {
      await autosaver.flushAll();
      return backupDatabase(t("backupDialogTitle"));
    }, "backupDone");

  const handleIconChange = useCallback(
    async (id: number, icon: string | null) => {
      const previous = pagesRef.current.find((p) => p.id === id)?.icon;
      setPages((current) => current.map((p) => (p.id === id ? { ...p, icon } : p)));
      try {
        await setPageIcon(id, icon);
        releaseImage(previous, icon);
      } catch (err) {
        showError(err);
        reloadPages();
      }
    },
    [showError, reloadPages],
  );

  const handleTitleChange = useCallback((id: number, title: string) => {
    setPages((current) => current.map((p) => (p.id === id ? { ...p, title } : p)));
  }, []);

  const movingPage = pages.find((p) => p.id === moveTargetId);
  const openPageFavorite = pages.some((p) => p.id === openPage?.id && p.favorite);

  const goHome = () => {
    setSelectedId(null);
    setTrashedPage(null);
    setCalendarOpen(false);
  };

  /** The pages opened last that are still in this workspace. */
  const recentPages = () => {
    if (workspaceId === null) return [];
    const byId = new Map(pages.map((page) => [page.id, page]));
    return recentVisits(workspaceId)
      .flatMap(({ pageId, at }) => {
        const page = byId.get(pageId);
        return page ? [{ page, at }] : [];
      });
  };

  return (
    <div
      className={focused ? "app focus-mode" : sidebarCollapsed ? "app sidebar-collapsed" : "app"}
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      {!sidebarCollapsed && !focused && <SidebarResizer width={sidebarWidth} onResize={setSidebarWidth} />}
      {!sidebarCollapsed && !focused && (
        <Sidebar
          pages={pages}
          labels={labels}
          labelEditing={labelEditing}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onCreate={handleCreatePage}
          onRename={handleRenamePage}
          onDelete={handleTrashPage}
          onMove={handleMovePage}
          onDropFiles={(files, parentId) => void handleDropFiles(files, parentId)}
          onMoveTo={setMoveTargetId}
          onToggleFavorite={(id, favorite) => void handleToggleFavorite(id, favorite)}
          onSearch={() => setSearchOpen(true)}
          onHome={goHome}
          calendarOpen={calendarOpen}
          onCalendar={() => {
            setSelectedId(null);
            setTrashedPage(null);
            setCalendarDay(null);
            setCalendarOpen(true);
          }}
          onCollapse={() => setSidebarCollapsed(true)}
          header={
            <WorkspaceSwitcher
              workspaces={workspaces}
              currentId={workspaceId}
              onSwitch={switchWorkspace}
              onCreate={handleCreateWorkspace}
              onUpdate={handleUpdateWorkspace}
              onToggleFavorite={(id, favorite) => void handleToggleWorkspaceFavorite(id, favorite)}
              onDelete={handleDeleteWorkspace}
            />
          }
          footer={
            <div className="sidebar-actions">
              <button
                type="button"
                className="sidebar-trash"
                onClick={() => setTrashOpen(true)}
                data-tour="trash"
              >
                <TrashIcon /> {t("trash")}
              </button>
              <button type="button" onClick={() => setSettingsOpen(true)} data-tour="settings">
                <GearIcon /> {t("settings")}
              </button>
            </div>
          }
        />
      )}

      <main className="content">
        {focused && (
          <button
            type="button"
            className="focus-exit"
            onClick={() => setFocusMode(false)}
            title={`${t("exitFocusMode")} (${FOCUS_SHORTCUT_LABEL} · Esc)`}
          >
            <FocusIcon />
            {t("exitFocusMode")}
          </button>
        )}
        {sidebarCollapsed && !focused && (
          <button
            type="button"
            className="icon-button sidebar-expand"
            onClick={() => setSidebarCollapsed(false)}
            aria-label={t("expandSidebar")}
            title={`${t("expandSidebar")} (${SIDEBAR_SHORTCUT_LABEL})`}
          >
            <PanelLeftIcon />
          </button>
        )}
        {openPage && !focused && (
          <div className="page-toolbar">
            <div className="page-toolbar-group">
              {/* PageEditor renders its undo and redo buttons here. */}
              <div className="page-history" ref={setHistorySlot} />
              <span className="page-toolbar-divider" aria-hidden="true" />
              <PageMenu
                loadInfo={loadPageInfo}
                items={[
                  {
                    section: "menuSectionView",
                    label: "favoritePage",
                    icon: <StarIcon />,
                    checked: openPageFavorite,
                    onSelect: () => void handleToggleFavorite(openPage.id, !openPageFavorite),
                  },
                  {
                    label: "fullWidth",
                    icon: <FullWidthIcon />,
                    checked: openPage.fullWidth,
                    onSelect: () => void handleToggleFullWidth(),
                  },
                  {
                    label: "focusMode",
                    icon: <FocusIcon />,
                    shortcut: FOCUS_SHORTCUT_LABEL,
                    onSelect: () => setFocusMode(true),
                  },
                  {
                    label: "pageHistory",
                    icon: <HistoryIcon />,
                    onSelect: () => setHistoryPageId(openPage.id),
                  },
                  {
                    label: "useAsInbox",
                    icon: <InboxIcon />,
                    checked: inboxPageId === openPage.id,
                    onSelect: () =>
                      void setInboxPage(inboxPageId === openPage.id ? null : openPage.id).catch(showError),
                  },
                  {
                    section: "menuSectionExport",
                    label: "copyMarkdown",
                    icon: <CopyIcon />,
                    onSelect: () => void handleCopyMarkdown(),
                  },
                  {
                    label: "exportPage",
                    icon: <DownloadIcon />,
                    onSelect: handleExportPage,
                    disabled: busy,
                  },
                  {
                    label: "exportPdf",
                    icon: <FileTextIcon />,
                    onSelect: () => void handleExportPdf(),
                    disabled: busy,
                  },
                  {
                    section: "menuSectionImport",
                    label: "importSubpages",
                    icon: <UploadIcon />,
                    onSelect: () => void handleImport("files", openPage.id),
                    disabled: busy,
                  },
                  {
                    label: "moveToTrash",
                    icon: <TrashIcon />,
                    danger: true,
                    onSelect: () => void handleTrashPage(openPage.id),
                  },
                ]}
              />
            </div>
          </div>
        )}
        <ErrorBoundary
          // A new screen (another page, an external edit, the calendar) starts afresh.
          key={
            trashedPage
              ? `trash:${trashedPage.id}`
              : openPage
                ? `page:${openPage.id}:${editorRevision}`
                : calendarOpen
                  ? "calendar"
                  : `home:${selectedId ?? ""}:${workspaceId ?? ""}`
          }
          fallback={(error, retry) => (
            <CrashNotice error={error} onRetry={retry} onHome={goHome} />
          )}
        >
        {trashedPage ? (
          <>
            <div className="trash-banner" role="status">
              <span className="trash-banner-icon">
                <TrashIcon />
              </span>
              <div className="trash-banner-text">
                <strong>{t("trashBannerTitle")}</strong>
                <span>
                  {format("trashBannerHint", {
                    date: format("trashedAt", {
                      date: formatTrashDate(new Date(trashedPage.deletedAt ?? Date.now())),
                    }),
                  })}
                </span>
              </div>
              <div className="trash-banner-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => void handleRestoreTrashedPage(trashedPage.id)}
                >
                  <RestoreIcon />
                  {t("restore")}
                </button>
                <button
                  type="button"
                  className="button danger"
                  onClick={() => void handleDeleteTrashedPage(trashedPage)}
                >
                  <TrashIcon />
                  {t("deleteForever")}
                </button>
              </div>
            </div>
            <PageEditor
              key={`trash:${trashedPage.id}:${language}`}
              page={trashedPage}
              title={trashedPage.title}
              onTitleChange={() => {}}
              icon={trashedPage.icon}
              onIconChange={() => {}}
              theme={theme.resolved}
              historySlot={null}
              onCreateSubpage={async () => null}
              onOpenPage={setSelectedId}
              onCoverChange={() => {}}
              labels={labels}
              pageLabels={trashedPage.labels}
              readOnly
            />
          </>
        ) : openPage ? (
          <PageEditor
            // A new revision (an external edit) remounts the editor with the new content.
            key={`${openPage.id}:${editorRevision}`}
            page={openPage}
            title={pages.find((p) => p.id === openPage.id)?.title ?? openPage.title}
            onTitleChange={handleTitleChange}
            icon={pages.find((p) => p.id === openPage.id)?.icon ?? openPage.icon}
            onIconChange={handleIconChange}
            theme={theme.resolved}
            historySlot={historySlot}
            onCreateSubpage={(title) => addPage(openPage.id, title)}
            onOpenPage={setSelectedId}
            onCoverChange={handleCoverChange}
            labels={labels}
            pageLabels={pages.find((p) => p.id === openPage.id)?.labels ?? openPage.labels}
            labelActions={labelActions(openPage.id)}
          />
        ) : calendarOpen && workspaceId !== null ? (
          <CalendarView
            key={calendarDay ?? "today"}
            initialDay={calendarDay ?? undefined}
            workspaceId={workspaceId}
            workspaceName={workspaceLabel(currentWorkspace)}
            revision={externalRevision}
            onError={showError}
            onNotice={setNotice}
          />
        ) : (
          selectedId === null ? (
            workspaceId !== null && (
              <HomeScreen
                workspaceId={workspaceId}
                workspaceName={workspaceLabel(currentWorkspace)}
                pages={pages}
                labels={labels}
                recent={recentPages()}
                revision={externalRevision}
                searchShortcut={SEARCH_SHORTCUT_LABEL}
                onCreatePage={() => void handleCreatePage(null)}
                onSearch={() => setSearchOpen(true)}
                onOpenPage={setSelectedId}
                onUseTemplate={(template) => void handleUseTemplate(template)}
                onOpenCalendar={(day) => {
                  setCalendarDay(day ?? null);
                  setCalendarOpen(true);
                }}
                onError={showError}
                onNotice={setNotice}
              />
            )
          ) : (
            <div className="empty-state">
              <p className="settings-description">{t("loadingPage")}</p>
            </div>
          )
        )}
        </ErrorBoundary>
      </main>

      {notice && <Toast notice={notice} onDismiss={dismissNotice} />}

      {tourOpen && <Tour steps={tourSteps()} onClose={closeTour} />}

      {settingsOpen && (
        <SettingsDialog
          theme={theme.preference}
          onThemeChange={theme.setPreference}
          customTheme={theme.custom}
          onCustomThemeChange={theme.setCustomTheme}
          workspaceTheme={currentWorkspace?.theme ?? null}
          onClearWorkspaceTheme={() => {
            if (currentWorkspace) void handleUpdateWorkspace(currentWorkspace.id, {
                name: currentWorkspace.name,
                icon: currentWorkspace.icon,
                color: currentWorkspace.color,
                theme: null,
              });
          }}
          workspaceName={workspaceLabel(currentWorkspace)}
          canExportAll={pages.length > 0}
          busy={busy}
          onExportAll={handleExportAll}
          onBackup={handleBackup}
          onImportFiles={() => void handleImport("files", null)}
          onImportFolder={() => void handleImport("folder", null)}
          onImportNotion={() => void handleImport("notion", null)}
          onImportObsidian={() => void handleImport("obsidian", null)}
          onStartTour={() => {
            setSettingsOpen(false);
            // Start from the start screen, where every part of the tour is visible.
            setSelectedId(null);
            setTrashedPage(null);
            setCalendarOpen(false);
            setSidebarCollapsed(false);
            setTourOpen(true);
          }}
          onOpenPage={(id) => {
            setSettingsOpen(false);
            void openPageAnywhere(id);
          }}
          onClose={closeSettings}
        />
      )}

      {importSummary && (
        <ImportSummaryDialog result={importSummary} onClose={closeImportSummary} />
      )}

      {movingPage && workspaceId !== null && (
        <MoveToDialog
          page={movingPage}
          currentWorkspaceId={workspaceId}
          workspaces={workspaces}
          onMove={(targetWorkspaceId, parentId) =>
            void handleMovePageTo(movingPage.id, targetWorkspaceId, parentId)
          }
          onError={showError}
          onClose={closeMoveTo}
        />
      )}

      {trashOpen && workspaceId !== null && (
        <TrashDialog
          workspaceId={workspaceId}
          workspaceName={workspaceLabel(currentWorkspace)}
          onRestore={handleRestorePage}
          onOpen={(id) => void handleOpenTrashedPage(id)}
          onError={showError}
          onClose={closeTrash}
        />
      )}

      {historyPageId !== null && historyPageId === openPage?.id && (
        <HistoryDialog
          pageId={historyPageId}
          onRestored={() => void handleVersionRestored()}
          onError={showError}
          onClose={closeHistory}
        />
      )}

      {searchOpen && workspaceId !== null && (
        <SearchDialog
          workspaceId={workspaceId}
          pages={pages}
          labels={labels}
          onSelect={setSelectedId}
          onClose={closeSearch}
          onError={showError}
        />
      )}

      {/* Last, so its dialogs open above Settings, where a check can start. */}
      <Updates
        tourOpen={tourOpen}
        onUpdateFound={(info) =>
          setNotice({
            kind: "info",
            persistent: true,
            icon: <DownloadIcon />,
            text: format("updateAvailableNotice", { version: info.version }),
            action: { label: t("updateSeeWhatsNew"), onAction: () => setUpdateDialogOpen(true) },
          })
        }
      />
    </div>
  );
}

export default App;
