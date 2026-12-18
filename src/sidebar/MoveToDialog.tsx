import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { listPages, type PageSummary } from "../api/pages";
import type { Workspace } from "../api/workspaces";
import { format, locale, t } from "../i18n";
import { MoveIcon } from "./icons";
import { PageGlyph } from "./PageGlyph";
import { buildChildrenMap, collectSubtreeIds, type ParentId } from "./tree";
import { WorkspaceAvatar, workspaceLabel } from "./WorkspaceAvatar";
import { IS_MOBILE } from "../platform";

/** A place a page can be moved to: a workspace root or under a page. */
interface Destination {
  key: string;
  workspace: Workspace;
  /** The parent page, or null for the workspace root. */
  page: PageSummary | null;
  depth: number;
  isCurrent: boolean;
}

interface MoveToDialogProps {
  page: PageSummary;
  currentWorkspaceId: number;
  workspaces: readonly Workspace[];
  onMove: (workspaceId: number, parentId: ParentId) => void;
  onError: (error: unknown) => void;
  onClose: () => void;
}

export function MoveToDialog(props: MoveToDialogProps) {
  const { page, currentWorkspaceId, workspaces, onMove, onError, onClose } = props;
  const [pagesByWorkspace, setPagesByWorkspace] = useState<Map<number, PageSummary[]> | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(workspaces.map(async (w) => [w.id, await listPages(w.id)] as const))
      .then((entries) => {
        if (!cancelled) setPagesByWorkspace(new Map(entries));
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [workspaces, onError]);

  /** Every destination in tree order, without the page itself and its subpages. */
  const destinations = useMemo<Destination[]>(() => {
    if (!pagesByWorkspace) return [];
    const result: Destination[] = [];
    for (const workspace of workspaces) {
      const pages = pagesByWorkspace.get(workspace.id) ?? [];
      const children = buildChildrenMap(pages);
      const excluded =
        workspace.id === currentWorkspaceId ? new Set(collectSubtreeIds(children, page.id)) : new Set<number>();
      const inCurrentWorkspace = workspace.id === currentWorkspaceId;
      result.push({
        key: `workspace-${workspace.id}`,
        workspace,
        page: null,
        depth: 0,
        isCurrent: inCurrentWorkspace && page.parentId === null,
      });
      const visit = (parentId: ParentId, depth: number) => {
        for (const child of children.get(parentId) ?? []) {
          if (excluded.has(child.id)) continue;
          result.push({
            key: `page-${child.id}`,
            workspace,
            page: child,
            depth,
            isCurrent: inCurrentWorkspace && page.parentId === child.id,
          });
          visit(child.id, depth + 1);
        }
      };
      visit(null, 1);
    }
    return result;
  }, [pagesByWorkspace, workspaces, currentWorkspaceId, page]);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase(locale());
    if (!needle) return destinations;
    return destinations.filter((d) => {
      const label = d.page ? d.page.title || t("untitledPage") : workspaceLabel(d.workspace);
      return label.toLocaleLowerCase(locale()).includes(needle);
    });
  }, [destinations, query]);

  const filtering = query.trim() !== "";

  // Keep the highlight on a selectable row when the list changes.
  useEffect(() => {
    const first = visible.findIndex((d) => !d.isCurrent);
    setActiveIndex(first === -1 ? 0 : first);
  }, [visible]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const choose = (destination: Destination | undefined) => {
    if (!destination || destination.isCurrent) return;
    onMove(destination.workspace.id, destination.page?.id ?? null);
    onClose();
  };

  /** Moves the highlight by `step`, skipping the current location. */
  const step = (direction: 1 | -1) => {
    let index = activeIndex;
    for (let i = 0; i < visible.length; i++) {
      index = (index + direction + visible.length) % visible.length;
      if (!visible[index].isCurrent) break;
    }
    setActiveIndex(index);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(visible[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const pageTitle = page.title || t("untitledPage");

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={format("moveToTitle", { title: pageTitle })}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="search-header">
          <MoveIcon />
          <input
            className="search-input"
            value={query}
            placeholder={format("moveToPlaceholder", { title: pageTitle })}
            aria-label={format("moveToPlaceholder", { title: pageTitle })}
            // On a phone the keyboard would cover the list, which is tapped more than searched.
            autoFocus={!IS_MOBILE}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <kbd>Esc</kbd>
        </div>

        {pagesByWorkspace && visible.length === 0 && (
          <div className="search-empty">
            <span className="icon-tile">
              <MoveIcon />
            </span>
            <div className="setting-row-title">{t("moveToNoMatch")}</div>
          </div>
        )}

        {visible.length > 0 && (
          <ul className="search-results move-destinations" role="listbox" ref={listRef}>
            {visible.map((destination, index) => (
              <li
                key={destination.key}
                data-index={index}
                role="option"
                aria-selected={index === activeIndex}
                aria-disabled={destination.isCurrent}
                className={[
                  "move-destination",
                  destination.page ? "is-page" : "is-workspace",
                  index === activeIndex && !destination.isCurrent && "active",
                  destination.isCurrent && "current",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{ paddingLeft: 10 + (filtering ? 0 : destination.depth * 18) }}
                onMouseMove={() => !destination.isCurrent && setActiveIndex(index)}
                onClick={() => choose(destination)}
              >
                {destination.page ? (
                  <PageGlyph icon={destination.page.icon} />
                ) : (
                  <WorkspaceAvatar workspace={destination.workspace} />
                )}
                <span className="move-destination-label">
                  {destination.page
                    ? destination.page.title || t("untitledPage")
                    : workspaceLabel(destination.workspace)}
                </span>
                {filtering && destination.page && (
                  <span className="move-destination-hint">{workspaceLabel(destination.workspace)}</span>
                )}
                {destination.isCurrent && <span className="move-destination-hint">{t("moveToCurrent")}</span>}
              </li>
            ))}
          </ul>
        )}

        <footer className="search-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t("searchNavigate")}
          </span>
          <span>
            <kbd>Enter</kbd> {t("moveToConfirm")}
          </span>
          <span>
            <kbd>Esc</kbd> {t("searchClose")}
          </span>
        </footer>
      </div>
    </div>
  );
}
