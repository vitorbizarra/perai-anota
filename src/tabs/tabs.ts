// The open tabs of a workspace: each shows the start screen, a page or the
// calendar, and keeps its own back and forward history. Pinned tabs stay at
// the start of the bar, never close by Ctrl+W, and open pages in a new tab
// instead of leaving the one pinned. Every function here returns the same
// state when nothing changes, so React skips the update.

export type TabLocation =
  | { kind: "home" }
  | { kind: "page"; pageId: number }
  | { kind: "calendar"; day: string | null };

export interface Tab {
  id: number;
  location: TabLocation;
  /** Where Back goes, the most recent last. */
  back: TabLocation[];
  /** Where Forward goes, the next one last. */
  forward: TabLocation[];
  pinned: boolean;
}

export interface TabsState {
  workspaceId: number;
  tabs: Tab[];
  activeId: number;
  /** Tabs closed in this session, the last closed last, for Ctrl+Shift+T. */
  closed: Tab[];
}

export const HOME: TabLocation = { kind: "home" };

const HISTORY_LIMIT = 50;
const CLOSED_LIMIT = 20;
const STORAGE_PREFIX = "perai-anota.tabs.";

let nextId = 1;

function newTab(location: TabLocation, pinned = false): Tab {
  return { id: nextId++, location, back: [], forward: [], pinned };
}

export function sameLocation(a: TabLocation, b: TabLocation): boolean {
  if (a.kind === "page" && b.kind === "page") return a.pageId === b.pageId;
  if (a.kind === "calendar" && b.kind === "calendar") return a.day === b.day;
  return a.kind === b.kind;
}

export function activeTab(state: TabsState): Tab {
  return state.tabs.find((tab) => tab.id === state.activeId) ?? state.tabs[0];
}

function pinnedCount(tabs: readonly Tab[]): number {
  return tabs.filter((tab) => tab.pinned).length;
}

function replaceTab(state: TabsState, tab: Tab): TabsState {
  return { ...state, tabs: state.tabs.map((t) => (t.id === tab.id ? tab : t)) };
}

/** Shows `location` in the active tab, adding the place it leaves to its history. */
export function navigate(state: TabsState, location: TabLocation): TabsState {
  const tab = activeTab(state);
  if (sameLocation(tab.location, location)) return state;
  // A pinned tab keeps its page: another page opens next to it.
  if (tab.pinned && tab.location.kind === "page" && location.kind === "page") {
    return openTab(state, location);
  }
  return replaceTab(state, {
    ...tab,
    location,
    back: [...tab.back, tab.location].slice(-HISTORY_LIMIT),
    forward: [],
  });
}

/** Opens `location` in a new tab after the active one (after the pinned ones, at least) and shows it. */
export function openTab(state: TabsState, location: TabLocation): TabsState {
  const tab = newTab(location);
  const activeIndex = state.tabs.findIndex((t) => t.id === state.activeId);
  const index = Math.max(activeIndex + 1, pinnedCount(state.tabs));
  const tabs = [...state.tabs];
  tabs.splice(index, 0, tab);
  return { ...state, tabs, activeId: tab.id };
}

/**
 * Shows the calendar on `day` (today when null): in the tab that already has
 * it, else in the active tab when that one is on the start screen, else in a
 * new tab.
 */
export function openCalendar(state: TabsState, day: string | null): TabsState {
  const location: TabLocation = { kind: "calendar", day };
  const existing = state.tabs.find((tab) => tab.location.kind === "calendar");
  if (existing) {
    const activated = { ...state, activeId: existing.id };
    if (sameLocation(existing.location, location) || day === null) return activated;
    return replaceTab(activated, { ...existing, location });
  }
  if (activeTab(state).location.kind === "home") return navigate(state, location);
  return openTab(state, location);
}

export function activate(state: TabsState, id: number): TabsState {
  if (id === state.activeId || !state.tabs.some((tab) => tab.id === id)) return state;
  return { ...state, activeId: id };
}

/** Ctrl+1…8 go to that tab, Ctrl+9 to the last one. */
export function activateNumber(state: TabsState, n: number): TabsState {
  const tab = n === 9 ? state.tabs[state.tabs.length - 1] : state.tabs[n - 1];
  return tab ? activate(state, tab.id) : state;
}

/** Goes to the next tab (`step` 1) or the previous one (-1), wrapping around. */
export function cycle(state: TabsState, step: 1 | -1): TabsState {
  const index = state.tabs.findIndex((tab) => tab.id === state.activeId);
  const next = state.tabs[(index + step + state.tabs.length) % state.tabs.length];
  return activate(state, next.id);
}

export function canGoBack(state: TabsState): boolean {
  return activeTab(state).back.length > 0;
}

export function canGoForward(state: TabsState): boolean {
  return activeTab(state).forward.length > 0;
}

export function goBack(state: TabsState): TabsState {
  const tab = activeTab(state);
  const previous = tab.back[tab.back.length - 1];
  if (!previous) return state;
  return replaceTab(state, {
    ...tab,
    location: previous,
    back: tab.back.slice(0, -1),
    forward: [...tab.forward, tab.location],
  });
}

export function goForward(state: TabsState): TabsState {
  const tab = activeTab(state);
  const next = tab.forward[tab.forward.length - 1];
  if (!next) return state;
  return replaceTab(state, {
    ...tab,
    location: next,
    back: [...tab.back, tab.location],
    forward: tab.forward.slice(0, -1),
  });
}

/** Removes tabs, remembering them for Ctrl+Shift+T. The last tab gives way to a start screen. */
function removeTabs(state: TabsState, ids: ReadonlySet<number>, remember: boolean): TabsState {
  if (ids.size === 0) return state;
  const removed = state.tabs.filter((tab) => ids.has(tab.id));
  if (removed.length === 0) return state;
  let tabs = state.tabs.filter((tab) => !ids.has(tab.id));
  let activeId = state.activeId;
  if (tabs.length === 0) {
    tabs = [newTab(HOME)];
    activeId = tabs[0].id;
  } else if (ids.has(activeId)) {
    // The tab to the right of the active one takes its place, else the one to its left.
    const index = state.tabs.findIndex((tab) => tab.id === activeId);
    const after = state.tabs.slice(index + 1).find((tab) => !ids.has(tab.id));
    const before = state.tabs.slice(0, index).reverse().find((tab) => !ids.has(tab.id));
    activeId = (after ?? before ?? tabs[0]).id;
  }
  const closed = remember ? [...state.closed, ...removed].slice(-CLOSED_LIMIT) : state.closed;
  return { ...state, tabs, activeId, closed };
}

export function closeTab(state: TabsState, id: number): TabsState {
  return removeTabs(state, new Set([id]), true);
}

/** Closes every tab but `id` and the pinned ones. */
export function closeOtherTabs(state: TabsState, id: number): TabsState {
  const ids = state.tabs.filter((tab) => tab.id !== id && !tab.pinned).map((tab) => tab.id);
  return activate(removeTabs(state, new Set(ids), true), id);
}

/** Closes the tabs to the right of `id`, except the pinned ones. */
export function closeTabsToRight(state: TabsState, id: number): TabsState {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  const ids = state.tabs.slice(index + 1).filter((tab) => !tab.pinned).map((tab) => tab.id);
  const next = removeTabs(state, new Set(ids), true);
  // The active tab was closed: the one the menu was opened on takes over.
  return next.tabs.some((tab) => tab.id === state.activeId) ? next : activate(next, id);
}

/** Opens the tab closed last again, with its history, next to the active one. */
export function reopenClosedTab(state: TabsState): TabsState {
  const tab = state.closed[state.closed.length - 1];
  if (!tab) return state;
  const reopened = { ...tab, id: nextId++ };
  const pinned = pinnedCount(state.tabs);
  const activeIndex = state.tabs.findIndex((t) => t.id === state.activeId);
  const index = reopened.pinned ? pinned : Math.max(activeIndex + 1, pinned);
  const tabs = [...state.tabs];
  tabs.splice(index, 0, reopened);
  return { ...state, tabs, activeId: reopened.id, closed: state.closed.slice(0, -1) };
}

/** Pins a tab (moving it after the other pinned ones) or unpins it (moving it after them). */
export function togglePin(state: TabsState, id: number): TabsState {
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab) return state;
  const rest = state.tabs.filter((t) => t.id !== id);
  const toggled = { ...tab, pinned: !tab.pinned };
  const tabs = [...rest];
  tabs.splice(pinnedCount(rest), 0, toggled);
  return { ...state, tabs };
}

/**
 * Moves tab `id` to `index` among the tabs, as counted without it. Pinned and
 * other tabs stay apart: a tab is kept on its own side of the pinned ones.
 */
export function moveTab(state: TabsState, id: number, index: number): TabsState {
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab) return state;
  const rest = state.tabs.filter((t) => t.id !== id);
  const pinned = pinnedCount(rest);
  const clamped = tab.pinned
    ? Math.min(Math.max(index, 0), pinned)
    : Math.min(Math.max(index, pinned), rest.length);
  if (state.tabs.indexOf(tab) === clamped) return state;
  const tabs = [...rest];
  tabs.splice(clamped, 0, tab);
  return { ...state, tabs };
}

/**
 * Takes out what no longer exists: tabs of pages that left the workspace (to
 * the trash, another workspace or for good) close, and their history forgets
 * them. `pageIds` are the workspace's pages.
 */
export function prune(state: TabsState, pageIds: ReadonlySet<number>): TabsState {
  const exists = (location: TabLocation) => location.kind !== "page" || pageIds.has(location.pageId);
  const gone = new Set(state.tabs.filter((tab) => !exists(tab.location)).map((tab) => tab.id));
  const historyChanged = state.tabs.some(
    (tab) => !gone.has(tab.id) && (!tab.back.every(exists) || !tab.forward.every(exists)),
  );
  const closedChanged = state.closed.some((tab) => !exists(tab.location));
  if (gone.size === 0 && !historyChanged && !closedChanged) return state;
  const cleaned: TabsState = {
    ...state,
    tabs: state.tabs.map((tab) =>
      gone.has(tab.id) ? tab : { ...tab, back: tab.back.filter(exists), forward: tab.forward.filter(exists) },
    ),
    closed: state.closed.filter((tab) => exists(tab.location)),
  };
  return removeTabs(cleaned, gone, false);
}

// Kept per workspace on this computer, like the recent pages.

interface StoredTab {
  location: TabLocation;
  back: TabLocation[];
  forward: TabLocation[];
  pinned: boolean;
}

interface StoredTabs {
  tabs: StoredTab[];
  active: number;
}

function isLocation(value: unknown): value is TabLocation {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v.kind === "home") return true;
  if (v.kind === "page") return typeof v.pageId === "number";
  if (v.kind === "calendar") return v.day === null || typeof v.day === "string";
  return false;
}

function locations(value: unknown): TabLocation[] {
  return Array.isArray(value) ? value.filter(isLocation) : [];
}

/** The workspace's tabs as left last time, or a single start screen. */
export function loadTabs(workspaceId: number): TabsState {
  const fresh = (): TabsState => {
    const tab = newTab(HOME);
    return { workspaceId, tabs: [tab], activeId: tab.id, closed: [] };
  };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_PREFIX + workspaceId) ?? "null") as Partial<StoredTabs> | null;
    if (!stored || !Array.isArray(stored.tabs)) return fresh();
    const tabs = stored.tabs.flatMap((item: Partial<StoredTab>) =>
      isLocation(item.location)
        ? [{ ...newTab(item.location, item.pinned === true), back: locations(item.back), forward: locations(item.forward) }]
        : [],
    );
    if (tabs.length === 0) return fresh();
    // Pinned tabs first, as the bar always shows them.
    tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    const active = tabs[typeof stored.active === "number" ? stored.active : 0] ?? tabs[0];
    return { workspaceId, tabs, activeId: active.id, closed: [] };
  } catch {
    return fresh();
  }
}

export function saveTabs(state: TabsState): void {
  const stored: StoredTabs = {
    tabs: state.tabs.map(({ location, back, forward, pinned }) => ({ location, back, forward, pinned })),
    active: Math.max(0, state.tabs.findIndex((tab) => tab.id === state.activeId)),
  };
  localStorage.setItem(STORAGE_PREFIX + state.workspaceId, JSON.stringify(stored));
}

export function forgetTabs(workspaceId: number): void {
  localStorage.removeItem(STORAGE_PREFIX + workspaceId);
}
