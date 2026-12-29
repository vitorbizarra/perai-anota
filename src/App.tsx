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
  listTrashedWorkspaces,
  listWorkspaces,
  restoreWorkspace,
  setWorkspaceFavorite,
  trashWorkspace,
  updateWorkspace,
  type Workspace,
} from "./api/workspaces";
import { setPagePrivate, setWorkspacePrivate } from "./api/vault";
import { autosaver } from "./editor/autosave";
import { recentVisits, recordVisit } from "./recentPages";
import { extractPlainText } from "./editor/plainText";
import { createPageFromTemplate, listTemplates, saveTemplate } from "./api/templates";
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
import { ArrowRightIcon, CloseIcon, CopyIcon, DownloadIcon, FileTextIcon, FocusIcon, FullWidthIcon, GearIcon, HistoryIcon, InboxIcon, LockIcon, MapIcon, PanelLeftIcon, RestoreIcon, StarIcon, TrashIcon, UndoIcon, UploadIcon, DuplicateIcon } from "./sidebar/icons";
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
import { WorkspaceSwitcher, type WorkspaceFields } from "./sidebar/WorkspaceSwitcher";
import { workspaceLabel } from "./sidebar/WorkspaceAvatar";
import { buildChildrenMap, collectSubtreeIds, treeOrder, type ParentId } from "./sidebar/tree";
import { useAppearance } from "./appearance";
import { acknowledgeClose, dataVersion } from "./api/app";
import { cleanUpUnusedMedia, saveMedia } from "./api/media";
import { printWithTitle } from "./print";
import { NavBar } from "./tabs/NavBar";
import { TabBar, type TabLabel } from "./tabs/TabBar";
import {
  activate,
  activateNumber,
  activeTab,
  canGoBack,
  canGoForward,
  closeOtherTabs,
  closeTab,
  closeTabsToRight,
  cycle,
  forgetTabs,
  goBack,
  goForward,
  HOME,
  loadTabs,
  moveTab,
  navigate,
  openCalendar,
  openTab,
  prune,
  reopenClosedTab,
  saveTabs,
  togglePin,
  type TabLocation,
  type TabsState,
} from "./tabs/tabs";
import { useTheme } from "./theme";
import { LockScreen } from "./vault/LockScreen";
import { ensureUnlocked, isLockedError, lockNow, onBeforeLock, useVault } from "./vault/vault";
import { VaultDialogs } from "./vault/VaultDialogs";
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

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** The tree of a locked workspace. */
const NO_PAGES: PageSummary[] = [];

type TabsChange = (state: TabsState) => TabsState;

/**
 * The tab shortcuts: Ctrl+T new tab, Ctrl+W close it, Ctrl+Shift+T reopen
 * the last closed, Ctrl+Tab / Ctrl+PageDown and back to switch, Ctrl+1…9 go
 * to a tab, Alt+← / Alt+→ (⌘[ / ⌘] on a Mac) back and forward.
 */
function tabShortcut(event: KeyboardEvent): TabsChange | null {
  const mod = event.ctrlKey || event.metaKey;
  if (event.altKey) {
    if (mod || event.shiftKey) return null;
    if (event.key === "ArrowLeft") return goBack;
    if (event.key === "ArrowRight") return goForward;
    return null;
  }
  if (!mod) return null;
  if (IS_MAC && event.metaKey && !event.shiftKey) {
    if (event.key === "[") return goBack;
    if (event.key === "]") return goForward;
  }
  const key = event.key.toLowerCase();
  if (key === "t") return event.shiftKey ? reopenClosedTab : (state) => openTab(state, HOME);
  if (key === "w" && !event.shiftKey) {
    return (state) => {
      const tab = activeTab(state);
      return tab.pinned ? state : closeTab(state, tab.id);
    };
  }
  if (event.key === "Tab") return (state) => cycle(state, event.shiftKey ? -1 : 1);
  if (event.key === "PageDown" && !event.shiftKey) return (state) => cycle(state, 1);
  if (event.key === "PageUp" && !event.shiftKey) return (state) => cycle(state, -1);
  if (!event.shiftKey && /^[1-9]$/.test(event.key)) {
    const n = Number(event.key);
    return (state) => activateNumber(state, n);
  }
  return null;
}

function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<number | null>(null);
  const [pages, setPages] = useState<PageSummary[]>([]);
  /** The workspace `pages` were loaded for; null while they load. */
  const [pagesFor, setPagesFor] = useState<number | null>(null);
  /** The current workspace's labels. */
  const [labels, setLabels] = useState<Label[]>([]);
  /** The current workspace's tabs; the active one says what the editor area shows. */
  const [tabsState, setTabsState] = useState<TabsState | null>(null);
  const tabsReady = tabsState !== null && tabsState.workspaceId === workspaceId;
  const location: TabLocation = tabsReady ? activeTab(tabsState).location : HOME;
  const selectedId = location.kind === "page" ? location.pageId : null;
  /** The calendar shows in its tab, on this day (today when null). */
  const calendarOpen = location.kind === "calendar";
  const calendarDay = location.kind === "calendar" ? location.day : null;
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
  const [inboxPageIds, setInboxPageIds] = useState<number[]>([]);
  // The tour opens by itself on the first launch; Settings › Help and the search start it again.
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
  const vault = useVault();
  /** The workspace is private and locked: only its name can be shown. */
  const workspaceLocked = currentWorkspace?.private === true && !vault.unlocked;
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
        const id = found.some((w) => w.id === stored) ? stored : (found[0]?.id ?? null);
        // With its tabs, so the start screen does not flash before the page they restore.
        if (id !== null) setTabsState(loadTabs(id));
        setWorkspaceId(id);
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
    listPages(workspaceId)
      .then((found) => {
        setPages(found);
        setPagesFor(workspaceId);
      })
      .catch(showError);
  }, [workspaceId, showError]);

  // Each workspace has its own tabs, kept on this computer.
  useEffect(() => {
    if (workspaceId === null) return;
    setTabsState((current) => (current?.workspaceId === workspaceId ? current : loadTabs(workspaceId)));
  }, [workspaceId]);

  useEffect(() => {
    if (tabsState) saveTabs(tabsState);
  }, [tabsState]);

  // Tabs of pages that left the workspace (to the trash, another workspace or
  // for good) close by themselves. Only once the pages are loaded: before
  // that, every page would look gone.
  useEffect(() => {
    if (pagesFor === null) return;
    const ids = new Set(pages.map((page) => page.id));
    setTabsState((current) => (current?.workspaceId === pagesFor ? prune(current, ids) : current));
  }, [pages, pagesFor]);

  /** Changes the tabs; any change of tab or place also leaves a page shown from the trash. */
  const changeTabs = useCallback((change: (state: TabsState) => TabsState) => {
    setTrashedPage(null);
    setTabsState((current) => (current ? change(current) : current));
  }, []);

  /** Shows a page (the start screen for null) in the active tab, or in a new one. */
  const selectPage = useCallback(
    (id: number | null, newTab = false) => {
      const target: TabLocation = id === null ? HOME : { kind: "page", pageId: id };
      changeTabs((state) => (newTab ? openTab(state, target) : navigate(state, target)));
    },
    [changeTabs],
  );

  useEffect(reloadPages, [reloadPages]);

  const reloadLabels = useCallback(() => {
    if (workspaceId === null) return;
    listLabels(workspaceId).then(setLabels).catch(showError);
  }, [workspaceId, showError]);

  useEffect(reloadLabels, [reloadLabels]);

  // Links to other pages show their current title and open them when clicked.
  useEffect(() => setLinkedPages(pages), [pages]);
  useEffect(() => setOpenPageHandler(selectPage), [selectPage]);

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
      const found = await listWorkspaces();
      setWorkspaces(found);
      if (workspaceId !== null && found.length > 0 && !found.some((w) => w.id === workspaceId)) {
        // An assistant moved the open workspace to the trash: show another one.
        await switchWorkspaceRef.current(found[0].id);
        const trashed = (await listTrashedWorkspaces()).find((w) => w.id === workspaceId);
        if (trashed) showWorkspaceTrashedRef.current(trashed, true);
        return;
      }
      const current = openPageRef.current;
      if (!current || current.locked || autosaver.hasPending(current.id)) return;
      const fresh = await getPage(current.id);
      // Locked meanwhile: the lock screen is showing.
      if (fresh.locked) return;
      // A page trashed meanwhile: its tab closes once the pages reload.
      if (fresh.deletedAt !== null) return;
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
  }, [workspaceId, reloadPages, reloadLabels, showError]);

  // Running in the background: the tray menu in the app's language, quitting
  // from the tray, and opening a page asked for by the quick capture window.
  useEffect(() => {
    setTrayLabels({ open: t("trayOpen"), capture: t("trayCapture"), quit: t("trayQuit") }).catch(
      (error: unknown) => console.error("Failed to set the tray menu", error),
    );
  }, [language]);

  useEffect(() => {
    const stopSettings = onBackgroundSettings((settings) =>
      setInboxPageIds(settings.inboxes.map((inbox) => inbox.pageId)),
    );
    const readSettings = () =>
      getBackgroundSettings().catch((error: unknown) => console.error("Failed to read background settings", error));
    void readSettings();
    // A quick note may have made a workspace's inbox page.
    const unlistenCapture = listen("pages-changed", () => void readSettings());
    const unlistenQuit = listen("quit-requested", () => {
      void autosaver.flushAll().finally(() => void quitApp());
    });
    const unlistenOpen = listen<number>("open-page", (event) => {
      void openPageAnywhereRef.current(event.payload);
    });
    return () => {
      stopSettings();
      void unlistenCapture.then((stop) => stop());
      void unlistenQuit.then((stop) => stop());
      void unlistenOpen.then((stop) => stop());
    };
  }, []);

  useEffect(() => onBeforeLock(() => autosaver.flushAll()), []);

  // Locking takes everything private off the screen; unlocking brings it back.
  const wasUnlocked = useRef(vault.unlocked);
  useEffect(() => {
    if (wasUnlocked.current === vault.unlocked) return;
    wasUnlocked.current = vault.unlocked;
    if (vault.unlocked) {
      // Edits that could not be saved before it locked.
      void autosaver.flushAll();
    } else {
      setTrashedPage((page) => (page?.private ? null : page));
      setTrashOpen(false);
      setHistoryPageId(null);
      setSearchOpen(false);
      setMoveTargetId(null);
    }
    reloadPages();
    setExternalRevision((revision) => revision + 1);
  }, [vault.unlocked, reloadPages]);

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
      } else {
        const change = tabShortcut(event);
        if (!change) return;
        event.preventDefault();
        event.stopPropagation();
        changeTabs(change);
      }
    };
    // The mouse's side buttons go back and forward, as in a browser. The
    // webview would act on them by itself, so they are stopped on press too.
    const handleMouse = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      if (event.type === "mouseup") changeTabs(event.button === 3 ? goBack : goForward);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handleMouse, true);
    window.addEventListener("mouseup", handleMouse, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handleMouse, true);
      window.removeEventListener("mouseup", handleMouse, true);
    };
  }, [changeTabs]);

  // Focus mode belongs to pages: going home or to the calendar ends it.
  useEffect(() => {
    if (selectedId === null) setFocusMode(false);
  }, [selectedId]);

  const openSummary = pages.find((page) => page.id === openPage?.id);
  const openPageLocked = openPage !== null && openPage.private && (openPage.locked || !vault.unlocked);
  /**
   * The open page, once it can be edited. Never while its title is only a
   * locked page's placeholder, which the editor would save.
   */
  const editablePage = openPageLocked || workspaceLocked || openSummary?.locked ? null : openPage;
  const focused = focusMode && editablePage !== null && trashedPage === null;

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

  // A private page loads again when it locks, unlocks or changes privacy.
  const selectedPrivacy = pages.find((page) => page.id === selectedId)?.private
    ? `private:${vault.unlocked}`
    : "open";

  // Load the selected page only after its pending edits are written, so quickly
  // leaving and returning to a page never shows stale content. Also reloads on a
  // language change, which recreates the editor with the new BlockNote locale.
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
  }, [selectedId, selectedPrivacy, language, showError]);

  /** Whether a page made or moved under `parentId` becomes private. */
  const isPrivatePlace = (parentId: ParentId) =>
    currentWorkspace?.private === true || pages.some((page) => page.id === parentId && page.private);

  /** Creates an empty page and resolves to its id, or null when it failed. */
  const addPage = async (parentId: ParentId, newTitle = ""): Promise<number | null> => {
    if (workspaceId === null) return null;
    if (isPrivatePlace(parentId) && !(await ensureUnlocked())) return null;
    try {
      const page = await createPage(workspaceId, parentId, newTitle);
      const { id, title, icon, position, private: isPrivate } = page;
      setPages((current) => [
        ...current,
        { id, parentId, title, icon, position, favorite: false, labels: [], private: isPrivate, locked: false },
      ]);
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
    if (id !== null) selectPage(id);
  };

  /** Creates a page at the root from a template and opens it. */
  const handleUseTemplate = async (template: PageTemplate) => {
    if (workspaceId === null) return;
    if (isPrivatePlace(null) && !(await ensureUnlocked())) return;
    const { title, blocks } = template.build();
    try {
      const page = await createPage(workspaceId, null, title);
      await savePage(page.id, title, JSON.stringify(blocks), extractPlainText(blocks));
      await setPageIcon(page.id, template.icon);
      setPages((current) => [
        ...current,
        {
          id: page.id,
          parentId: null,
          title,
          icon: template.icon,
          position: page.position,
          favorite: false,
          labels: [],
          private: page.private,
          locked: false,
        },
      ]);
      selectPage(page.id);
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  /** Starts the tour from the start screen, where every part of it is visible. */
  const startTour = () => {
    goHome();
    setSidebarCollapsed(false);
    setTourOpen(true);
  };

  /** Creates a page at the root from one of the user's own templates and opens it. */
  const handleUseSavedTemplate = async (templateId: number) => {
    if (workspaceId === null) return;
    if (isPrivatePlace(null) && !(await ensureUnlocked())) return;
    try {
      const page = await createPageFromTemplate(workspaceId, templateId);
      const { id, parentId, title, icon, position, favorite, labels, private: isPrivate, locked } = page;
      setPages((current) => [
        ...current,
        { id, parentId, title, icon, position, favorite, labels, private: isPrivate, locked },
      ]);
      selectPage(id);
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  /** Saves the open page as a template, over the one with the same name if the user agrees. */
  const handleSaveAsTemplate = async () => {
    if (!openPage) return;
    const { id } = openPage;
    try {
      await autosaver.flush(id);
      const { title } = await getPage(id);
      const same = (await listTemplates()).find((template) => template.title === title);
      if (same) {
        const replace = await confirm({
          title: t("replaceTemplateTitle"),
          description: format("replaceTemplateDescription", { title: title || t("untitledPage") }),
          confirmLabel: t("replaceTemplateAction"),
        });
        if (!replace) return;
      }
      await saveTemplate(id, same?.id ?? null);
      setNotice({
        kind: "info",
        text: format("templateSaved", { title: title || t("untitledPage") }),
      });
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
    const sealing = isPrivatePlace(parentId) && !pages.find((p) => p.id === id)?.private;
    if (sealing && !(await ensureUnlocked())) return;
    setPages((current) => current.map((p) => (p.id === id ? { ...p, parentId, position } : p)));
    try {
      if (sealing) await autosaver.flushAll();
      await movePage(id, parentId, position);
      // It became private with its subpages.
      if (sealing) reloadPages();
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
        let page = await getPage(id);
        if (page.locked) {
          if (!(await ensureUnlocked())) return;
          page = await getPage(id);
        }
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
      selectPage(id);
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
      try {
        await movePageTo(id, targetWorkspaceId, parentId);
      } catch (err) {
        // Into a private place, which needs the vault open.
        if (!isLockedError(err)) throw err;
        if (!(await ensureUnlocked())) return;
        await movePageTo(id, targetWorkspaceId, parentId);
      }
      if (targetWorkspaceId === workspaceId) {
        reloadPages();
        setNotice({ kind: "info", text: format("pageMoved", { title }) });
        return;
      }
      // The page left this workspace: drop it from the tree (its tabs close) and offer to follow it.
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
            void switchWorkspace(targetWorkspaceId).then(() => selectPage(id));
          },
        },
      });
    } catch (err) {
      showError(err);
      reloadPages();
    }
  };

  /** Saves pending edits and shows another workspace, with its own tabs. */
  const switchWorkspace = async (id: number) => {
    if (id === workspaceId) return;
    await autosaver.flushAll();
    setTabsState(loadTabs(id));
    setTrashedPage(null);
    setPages([]);
    setPagesFor(null);
    setWorkspaceId(id);
  };
  const switchWorkspaceRef = useRef(switchWorkspace);
  switchWorkspaceRef.current = switchWorkspace;

  /**
   * Files dropped on the sidebar: a Markdown file becomes a page with its
   * text, any other file a page holding it (an image, video or audio shows
   * as such), titled with the file's name. Opens the last page made.
   */
  const handleDropFiles = async (files: File[], parentId: number | null) => {
    if (workspaceId === null || files.length === 0) return;
    if (isPrivatePlace(parentId) && !(await ensureUnlocked())) return;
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
    if (lastId !== null) selectPage(lastId);
    if (made > 1) setNotice({ kind: "info", text: format("filesDropped", { count: String(made) }) });
  };

  /** Opens a page of any workspace, switching to its workspace if needed. */
  const openPageAnywhere = async (id: number) => {
    try {
      const page = await getPage(id);
      if (page.deletedAt !== null) return;
      if (page.workspaceId !== workspaceId) {
        await switchWorkspace(page.workspaceId);
      } else if (!pagesRef.current.some((p) => p.id === id)) {
        // Made elsewhere (e.g. a quick note): know it before its tab opens,
        // or the tab would look like one of a page gone.
        setPages(await listPages(page.workspaceId));
      }
      selectPage(id);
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

  /** Asks before private content goes back to being readable. */
  const confirmUnprotect = (name: string, description: MessageKey) =>
    confirm({
      title: t("confirmUnprotectTitle"),
      description: format(description, { name }),
      confirmLabel: t("removeProtection"),
      confirmIcon: <LockIcon />,
      tone: "danger",
    });

  /** Makes a page private with its subpages, or removes that. */
  const handleTogglePagePrivate = async (id: number, isPrivate: boolean) => {
    if (!(await ensureUnlocked())) return;
    const title = pagesRef.current.find((p) => p.id === id)?.title || t("untitledPage");
    if (!isPrivate && !(await confirmUnprotect(title, "confirmUnprotectPage"))) return;
    try {
      await autosaver.flushAll();
      await setPagePrivate(id, isPrivate);
      setNotice({ kind: "info", text: t(isPrivate ? "pageMadePrivate" : "protectionRemoved") });
    } catch (err) {
      showError(err);
    }
    // The open page loads again with it (see `selectedPrivacy`).
    reloadPages();
  };

  /** What the menus offer for a page's privacy; null when a private place decides it. */
  const privacyOf = (page: PageSummary) =>
    isPrivatePlace(page.parentId)
      ? null
      : { on: page.private, toggle: () => void handleTogglePagePrivate(page.id, !page.private) };

  const handleToggleWorkspacePrivate = async (id: number, isPrivate: boolean) => {
    if (!(await ensureUnlocked())) return;
    const name = workspaceLabel(workspaces.find((w) => w.id === id));
    if (!isPrivate && !(await confirmUnprotect(name, "confirmUnprotectWorkspace"))) return;
    try {
      await autosaver.flushAll();
      await setWorkspacePrivate(id, isPrivate);
      setWorkspaces(await listWorkspaces());
      setNotice({ kind: "info", text: t(isPrivate ? "workspaceMadePrivate" : "protectionRemoved") });
    } catch (err) {
      showError(err);
    }
    reloadPages();
  };

  /** Takes a workspace out of the trash; `open` also switches to it. */
  const handleRestoreWorkspace = async (id: number, open = false) => {
    try {
      await restoreWorkspace(id);
      const found = await listWorkspaces();
      setWorkspaces(found);
      const goTo = () => {
        setTrashOpen(false);
        void switchWorkspaceRef.current(id);
      };
      if (open) goTo();
      setNotice({
        kind: "info",
        text: format("workspaceRestored", { name: workspaceLabel(found.find((w) => w.id === id)) }),
        action: open ? undefined : { label: t("goToWorkspace"), icon: <ArrowRightIcon />, onAction: goTo },
      });
    } catch (err) {
      showError(err);
    }
  };

  /** Says a workspace went to the trash, offering to undo; `wasOpen` also goes back to it. */
  const showWorkspaceTrashed = (workspace: Pick<Workspace, "id" | "name">, wasOpen: boolean) =>
    setNotice({
      kind: "info",
      text: format("workspaceTrashed", { name: workspaceLabel(workspace) }),
      action: {
        label: t("undo"),
        icon: <UndoIcon />,
        onAction: () => void handleRestoreWorkspace(workspace.id, wasOpen),
      },
    });
  const showWorkspaceTrashedRef = useRef(showWorkspaceTrashed);
  showWorkspaceTrashedRef.current = showWorkspaceTrashed;

  /** Moves a workspace to the trash with everything in it, offering to undo. */
  const handleTrashWorkspace = async (id: number) => {
    const workspace = workspaces.find((w) => w.id === id);
    const remaining = workspaces.filter((w) => w.id !== id);
    if (!workspace || remaining.length === 0) return;
    const confirmed = await confirm({
      title: t("confirmTrashTitle"),
      description: format("confirmTrashWorkspace", { name: workspaceLabel(workspace) }),
      confirmLabel: t("confirmTrashAction"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (!confirmed) return;
    const wasOpen = id === workspaceId;
    try {
      // Its pages keep their content, so write pending edits first.
      await autosaver.flushAll();
      await trashWorkspace(id);
      if (wasOpen) await switchWorkspace(remaining[0].id);
      setWorkspaces((current) => current.filter((w) => w.id !== id));
      showWorkspaceTrashed(workspace, wasOpen);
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

  const handleExportAll = async () => {
    const readable = pages.filter((page) => !page.locked);
    // Files anyone can open: private pages only go along if the user says so.
    if (
      readable.some((page) => page.private) &&
      !(await confirm({
        title: t("exportPrivateTitle"),
        description: t("exportPrivateDescription"),
        confirmLabel: t("exportPrivateAction"),
        confirmIcon: <DownloadIcon />,
      }))
    ) {
      return;
    }
    await runFileTask(async () => {
      await autosaver.flushAll();
      // Siblings in position order; Rust keeps this order inside each folder.
      const ordered = [...buildChildrenMap(readable).values()].flat();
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
    }, readable.length < pages.length ? "exportAllDoneWithoutPrivate" : "exportAllDone");
  };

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
    if (isPrivatePlace(parentId) && !(await ensureUnlocked())) return;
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
      if (result.firstId !== null) selectPage(result.firstId);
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

  const goHome = () => selectPage(null);

  // The start screen and search leave locked pages out.
  const readablePages = useMemo(() => pages.filter((page) => !page.locked), [pages]);
  const pagesById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  // The open page's neighbours in the sidebar's order, offered at its end.
  const readingOrder = useMemo(() => treeOrder(buildChildrenMap(pages)), [pages]);
  const showPageSequence = useAppearance().pageSequence;
  const openPageIndex = openPage && showPageSequence ? readingOrder.findIndex((page) => page.id === openPage.id) : -1;
  const previousPage = openPageIndex > 0 ? readingOrder[openPageIndex - 1] : undefined;
  const nextPage = openPageIndex >= 0 ? readingOrder[openPageIndex + 1] : undefined;

  /** The title and icon a tab shows for where it is. */
  const describeLocation = (target: TabLocation): TabLabel => {
    if (target.kind === "home") return { title: t("home"), icon: null };
    if (target.kind === "calendar") return { title: t("calendar"), icon: null };
    const page = pagesById.get(target.pageId);
    const loaded = openPage?.id === target.pageId ? openPage : null;
    return {
      title: (page?.title ?? loaded?.title) || t("untitledPage"),
      // A null icon in the list means it was removed, even if the loaded page still has it.
      icon: (page ?? loaded)?.icon ?? null,
    };
  };

  /** The pages opened last that are still in this workspace. */
  const recentPages = () => {
    if (workspaceId === null) return [];
    const byId = new Map(readablePages.map((page) => [page.id, page]));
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
          pages={workspaceLocked ? NO_PAGES : pages}
          labels={labels}
          labelEditing={labelEditing}
          selectedId={selectedId}
          onSelect={selectPage}
          onCreate={handleCreatePage}
          onRename={handleRenamePage}
          onDelete={handleTrashPage}
          onMove={handleMovePage}
          onDropFiles={(files, parentId) => void handleDropFiles(files, parentId)}
          onMoveTo={setMoveTargetId}
          onToggleFavorite={(id, favorite) => void handleToggleFavorite(id, favorite)}
          privacyOf={privacyOf}
          onUnlock={() => void ensureUnlocked()}
          onSearch={() => setSearchOpen(true)}
          onHome={goHome}
          calendarOpen={calendarOpen}
          onCalendar={() => changeTabs((state) => openCalendar(state, null))}
          onCollapse={() => setSidebarCollapsed(true)}
          header={
            <WorkspaceSwitcher
              workspaces={workspaces}
              currentId={workspaceId}
              onSwitch={switchWorkspace}
              onCreate={handleCreateWorkspace}
              onUpdate={handleUpdateWorkspace}
              onToggleFavorite={(id, favorite) => void handleToggleWorkspaceFavorite(id, favorite)}
              onTrash={(id) => void handleTrashWorkspace(id)}
              onTogglePrivate={(id, isPrivate) => void handleToggleWorkspacePrivate(id, isPrivate)}
            />
          }
          footer={
            <div className="sidebar-actions">
              {vault.configured && (
                <button
                  type="button"
                  onClick={() => {
                    if (vault.unlocked) lockNow().catch(showError);
                    else void ensureUnlocked();
                  }}
                >
                  <LockIcon /> {t(vault.unlocked ? "vaultLock" : "vaultUnlock")}
                </button>
              )}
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

      <main className="main">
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
        {!focused && tabsReady && (
          <TabBar
            tabs={tabsState.tabs}
            activeId={trashedPage ? -1 : tabsState.activeId}
            describe={describeLocation}
            onActivate={(id) => changeTabs((state) => activate(state, id))}
            onClose={(id) => changeTabs((state) => closeTab(state, id))}
            onCloseOthers={(id) => changeTabs((state) => closeOtherTabs(state, id))}
            onCloseToRight={(id) => changeTabs((state) => closeTabsToRight(state, id))}
            onTogglePin={(id) => changeTabs((state) => togglePin(state, id))}
            onReopenClosed={tabsState.closed.length > 0 ? () => changeTabs(reopenClosedTab) : null}
            onNew={() => changeTabs((state) => openTab(state, HOME))}
            onMove={(id, index) => changeTabs((state) => moveTab(state, id, index))}
            leading={
              sidebarCollapsed && (
                <button
                  type="button"
                  className="icon-button sidebar-expand"
                  onClick={() => setSidebarCollapsed(false)}
                  aria-label={t("expandSidebar")}
                  title={`${t("expandSidebar")} (${SIDEBAR_SHORTCUT_LABEL})`}
                >
                  <PanelLeftIcon />
                </button>
              )
            }
          />
        )}
        {!focused && tabsReady && !trashedPage && (
          <NavBar
            location={location}
            pagesById={pagesById}
            canGoBack={canGoBack(tabsState)}
            canGoForward={canGoForward(tabsState)}
            onBack={() => changeTabs(goBack)}
            onForward={() => changeTabs(goForward)}
            onOpenPage={selectPage}
            trailing={
              openPage && editablePage && (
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
                          checked: inboxPageIds.includes(openPage.id),
                          onSelect: () =>
                            void setInboxPage(openPage.id, !inboxPageIds.includes(openPage.id)).catch(showError),
                        },
                        {
                          label: "saveAsTemplate",
                          icon: <DuplicateIcon />,
                          // Templates are not encrypted.
                          disabled: openPage.private,
                          onSelect: () => void handleSaveAsTemplate(),
                        },
                        {
                          label: "privatePage",
                          icon: <LockIcon />,
                          checked: openPage.private,
                          disabled: !openSummary || !privacyOf(openSummary),
                          onSelect: () => void handleTogglePagePrivate(openPage.id, !openPage.private),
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
              )
            }
          />
        )}
        <div className="content">
        <ErrorBoundary
          // A new screen (another page, an external edit, the calendar) starts afresh.
          key={
            trashedPage
              ? `trash:${trashedPage.id}`
              : workspaceLocked || openPageLocked
                ? "locked"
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
              onOpenPage={selectPage}
              onCoverChange={() => {}}
              labels={labels}
              pageLabels={trashedPage.labels}
              readOnly
            />
          </>
        ) : workspaceLocked || openPageLocked ? (
          <LockScreen kind={workspaceLocked ? "workspace" : "page"} />
        ) : openPage && editablePage ? (
          <PageEditor
            // A new revision (an external edit) remounts the editor with the new content.
            key={`${openPage.id}:${editorRevision}`}
            page={openPage}
            title={pages.find((p) => p.id === openPage.id)?.title ?? openPage.title}
            onTitleChange={handleTitleChange}
            icon={(pagesById.get(openPage.id) ?? openPage).icon}
            onIconChange={handleIconChange}
            theme={theme.resolved}
            historySlot={historySlot}
            onCreateSubpage={(title) => addPage(openPage.id, title)}
            onOpenPage={selectPage}
            onCoverChange={handleCoverChange}
            labels={labels}
            pageLabels={pages.find((p) => p.id === openPage.id)?.labels ?? openPage.labels}
            labelActions={labelActions(openPage.id)}
            previousPage={previousPage}
            nextPage={nextPage}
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
                pages={readablePages}
                labels={labels}
                recent={recentPages()}
                revision={externalRevision}
                searchShortcut={SEARCH_SHORTCUT_LABEL}
                onCreatePage={() => void handleCreatePage(null)}
                onSearch={() => setSearchOpen(true)}
                onOpenPage={selectPage}
                onUseTemplate={(template) => void handleUseTemplate(template)}
                onUseSavedTemplate={(id) => void handleUseSavedTemplate(id)}
                onOpenCalendar={(day) => changeTabs((state) => openCalendar(state, day ?? null))}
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
        </div>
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
          canExportAll={readablePages.length > 0}
          busy={busy}
          onExportAll={() => void handleExportAll()}
          onBackup={handleBackup}
          onImportFiles={() => void handleImport("files", null)}
          onImportFolder={() => void handleImport("folder", null)}
          onImportNotion={() => void handleImport("notion", null)}
          onImportObsidian={() => void handleImport("obsidian", null)}
          onStartTour={() => {
            setSettingsOpen(false);
            startTour();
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
          onRestoreWorkspace={(id) => handleRestoreWorkspace(id)}
          onDeleteWorkspace={async (id) => {
            await deleteWorkspace(id);
            forgetTabs(id);
          }}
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
          pages={readablePages}
          labels={labels}
          commands={[
            { label: t("tourCommand"), keywords: t("tourCommandKeywords"), icon: <MapIcon />, onSelect: startTour },
          ]}
          onSelect={selectPage}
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

      <VaultDialogs />
    </div>
  );
}

export default App;
