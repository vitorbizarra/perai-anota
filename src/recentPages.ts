// Pages visited recently, per workspace, for the start screen. Kept on this
// computer only (localStorage), like the other view preferences.

export interface RecentVisit {
  pageId: number;
  /** When the page was last opened, in milliseconds since the epoch. */
  at: number;
}

const STORAGE_KEY = "perai-anota.recentPages";
/** Visits kept per workspace; more than shown, so trashed pages leave room. */
const MAX_KEPT = 12;

type Store = Record<string, RecentVisit[]>;

function load(): Store {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

/** Remembers that a page was just opened. */
export function recordVisit(workspaceId: number, pageId: number): void {
  const store = load();
  const visits = (store[workspaceId] ?? []).filter((visit) => visit.pageId !== pageId);
  store[workspaceId] = [{ pageId, at: Date.now() }, ...visits].slice(0, MAX_KEPT);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

/** The workspace's visits, most recent first. */
export function recentVisits(workspaceId: number): RecentVisit[] {
  const visits = load()[workspaceId];
  return Array.isArray(visits)
    ? visits.filter((visit) => typeof visit?.pageId === "number" && typeof visit?.at === "number")
    : [];
}
