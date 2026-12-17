import type { PageSummary } from "../api/pages";

export type ParentId = number | null;

/** Children of each parent, sorted by position. Root pages are under `null`. */
export type ChildrenMap = Map<ParentId, PageSummary[]>;

export function buildChildrenMap(pages: readonly PageSummary[]): ChildrenMap {
  const map: ChildrenMap = new Map();
  for (const page of pages) {
    const siblings = map.get(page.parentId) ?? [];
    siblings.push(page);
    map.set(page.parentId, siblings);
  }
  for (const siblings of map.values()) siblings.sort((a, b) => a.position - b.position);
  return map;
}

/** Every page in the sidebar's reading order: each page, then the pages below it. */
export function treeOrder(children: ChildrenMap): PageSummary[] {
  const order: PageSummary[] = [];
  const visit = (parentId: ParentId) => {
    for (const page of children.get(parentId) ?? []) {
      order.push(page);
      visit(page.id);
    }
  };
  visit(null);
  return order;
}

/** The page itself plus every page below it. */
export function collectSubtreeIds(children: ChildrenMap, id: number): number[] {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const child of children.get(ids[i]) ?? []) ids.push(child.id);
  }
  return ids;
}

/** True when `candidate` is `ancestor` itself or lies somewhere below it. */
export function isInSubtree(
  pagesById: ReadonlyMap<number, PageSummary>,
  ancestor: number,
  candidate: number,
): boolean {
  let current: number | null = candidate;
  while (current !== null) {
    if (current === ancestor) return true;
    current = pagesById.get(current)?.parentId ?? null;
  }
  return false;
}

export type DropZone = "before" | "after" | "inside";

export interface DropTarget {
  parentId: ParentId;
  position: number;
}

/**
 * Where `draggedId` lands when dropped on `target` in `zone`. Positions are
 * midpoints between neighbours, so only the moved page changes.
 */
export function resolveDrop(
  children: ChildrenMap,
  draggedId: number,
  target: PageSummary,
  zone: DropZone,
): DropTarget {
  if (zone === "inside") {
    return { parentId: target.id, position: endPosition(children, target.id, draggedId) };
  }
  const siblings = (children.get(target.parentId) ?? []).filter((p) => p.id !== draggedId);
  const index = siblings.findIndex((p) => p.id === target.id);
  const before = zone === "before" ? siblings[index - 1] : target;
  const after = zone === "before" ? target : siblings[index + 1];
  let position: number;
  if (before && after) position = (before.position + after.position) / 2;
  else if (before) position = before.position + 1;
  else if (after) position = after.position - 1;
  else position = 1;
  return { parentId: target.parentId, position };
}

/** A position after every child of `parentId`, ignoring `excludeId`. */
export function endPosition(children: ChildrenMap, parentId: ParentId, excludeId?: number): number {
  const siblings = (children.get(parentId) ?? []).filter((p) => p.id !== excludeId);
  return siblings.length > 0 ? siblings[siblings.length - 1].position + 1 : 1;
}
