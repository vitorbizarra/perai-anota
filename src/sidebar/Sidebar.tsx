import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import type { Label } from "../api/labels";
import type { PageSummary } from "../api/pages";
import { LabelDots, type LabelEditActions } from "../editor/PageLabels";
import { t } from "../i18n";
import { PageGlyph } from "./PageGlyph";
import { PageHoverCard, useHoverCard } from "./PageHoverCard";
import { ActiveLabelFilter, LabelFilterButton } from "./LabelFilter";
import { ContextMenu } from "../ui/ContextMenu";
import {
  CalendarIcon,
  ChevronIcon,
  DotsIcon,
  HomeIcon,
  LockIcon,
  MoveIcon,
  PanelLeftIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  TabIcon,
  TrashIcon,
} from "./icons";
import {
  buildChildrenMap,
  endPosition,
  isInSubtree,
  resolveDrop,
  type ChildrenMap,
  type DropTarget,
  type DropZone,
  type ParentId,
} from "./tree";

const EXPANDED_STORAGE_KEY = "perai-anota.sidebar.expanded";

function loadExpanded(): Set<number> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(EXPANDED_STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((v) => typeof v === "number") : []);
  } catch {
    return new Set();
  }
}

export interface SidebarProps {
  pages: readonly PageSummary[];
  /** The workspace's labels, shown as dots after the titles of their pages. */
  labels: readonly Label[];
  /** Edits and deletes labels from the filter menu. */
  labelEditing: LabelEditActions;
  selectedId: number | null;
  /** Opens a page: in the active tab, or in a new one with Ctrl+click, the middle button or the menu. */
  onSelect: (id: number, newTab?: boolean) => void;
  onCreate: (parentId: ParentId) => void;
  onRename: (id: number, title: string) => void;
  onDelete: (id: number) => void;
  onMove: (id: number, parentId: ParentId, position: number) => void;
  /** Files dropped from outside the app: each becomes a page under `parentId`. */
  onDropFiles: (files: File[], parentId: ParentId) => void;
  /** Opens the "move to" picker for a page. */
  onMoveTo: (id: number) => void;
  /** Adds a page to the favorites, or takes it out. */
  onToggleFavorite: (id: number, favorite: boolean) => void;
  /** Makes a page private, or removes that; null where it cannot be changed. */
  privacyOf: (page: PageSummary) => { on: boolean; toggle: () => void } | null;
  /** Asks for the password to read a locked page. */
  onUnlock: () => void;
  onSearch: () => void;
  /** Closes the open page and shows the start screen. */
  onHome: () => void;
  /** Whether the calendar is showing instead of a page or the start screen. */
  calendarOpen: boolean;
  /** Closes the open page and shows the calendar. */
  onCalendar: () => void;
  onCollapse: () => void;
  /** Shown at the top of the sidebar, next to the collapse button. */
  header?: ReactNode;
  /** Extra controls shown at the bottom of the sidebar. */
  footer?: ReactNode;
}

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const SEARCH_SHORTCUT_LABEL = IS_MAC ? "⌘K" : "Ctrl+K";
export const SIDEBAR_SHORTCUT_LABEL = IS_MAC ? "⌘\\" : "Ctrl+\\";
export const FOCUS_SHORTCUT_LABEL = IS_MAC ? "⇧⌘F" : "Ctrl+Shift+F";

/** Where the dragged page would land; `id: null` means the end of the root level. */
interface DropHint {
  id: number | null;
  zone: DropZone;
}

function zoneFromPointer(event: DragEvent<HTMLElement>): DropZone {
  const rect = event.currentTarget.getBoundingClientRect();
  const ratio = (event.clientY - rect.top) / rect.height;
  if (ratio < 0.25) return "before";
  if (ratio > 0.75) return "after";
  return "inside";
}

export function Sidebar(props: SidebarProps) {
  const {
    pages,
    labels,
    labelEditing,
    selectedId,
    onSelect,
    onCreate,
    onRename,
    onDelete,
    onMove,
    onDropFiles,
    onMoveTo,
    onToggleFavorite,
    privacyOf,
    onUnlock,
    onSearch,
    onHome,
    calendarOpen,
    onCalendar,
    onCollapse,
    header,
    footer,
  } = props;
  const homeSelected = selectedId === null && !calendarOpen;
  const children = useMemo(() => buildChildrenMap(pages), [pages]);
  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const labelsById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  // Filtering by labels shows the pages with any of them, under their
  // ancestors (dimmed) so they keep their place in the tree.
  const [labelFilter, setLabelFilter] = useState<number[]>([]);
  const filterLabels = useMemo(
    () => labels.filter((label) => labelFilter.includes(label.id)),
    [labels, labelFilter],
  );
  const filtering = filterLabels.length > 0;
  const { treeChildren, matches } = useMemo(() => {
    const matches = new Set<number>();
    if (!filtering) return { treeChildren: children, matches };
    const wanted = new Set(filterLabels.map((label) => label.id));
    const visible = new Set<number>();
    for (const page of pages) {
      if (!page.labels.some((id) => wanted.has(id))) continue;
      matches.add(page.id);
      let current: number | null = page.id;
      while (current !== null && !visible.has(current)) {
        visible.add(current);
        current = pagesById.get(current)?.parentId ?? null;
      }
    }
    const treeChildren: ChildrenMap = new Map();
    for (const [parentId, siblings] of children) {
      const shown = siblings.filter((page) => visible.has(page.id));
      if (shown.length > 0) treeChildren.set(parentId, shown);
    }
    return { treeChildren, matches };
  }, [filtering, filterLabels, pages, pagesById, children]);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);
  const [expanded, setExpanded] = useState(loadExpanded);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  /** Page whose "⋯" menu is open, and where to show it. */
  const [rowMenu, setRowMenu] = useState<{ pageId: number; x: number; y: number } | null>(null);
  const closeRowMenu = useCallback(() => setRowMenu(null), []);
  const rowMenuPage = rowMenu ? pagesById.get(rowMenu.pageId) : undefined;
  const rowMenuFavorite = rowMenuPage?.favorite === true;
  const rowMenuPrivacy = rowMenuPage && !rowMenuPage.locked ? privacyOf(rowMenuPage) : null;

  useEffect(() => {
    localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...expanded]));
  }, [expanded]);

  // Expand the ancestors of a newly selected page (e.g. opened from search) so it
  // is visible. Runs on selection only, so collapsing a branch later sticks.
  const pagesByIdRef = useRef(pagesById);
  pagesByIdRef.current = pagesById;
  useEffect(() => {
    if (selectedId === null) return;
    const byId = pagesByIdRef.current;
    const ancestors: number[] = [];
    let parentId = byId.get(selectedId)?.parentId ?? null;
    while (parentId !== null && !ancestors.includes(parentId)) {
      ancestors.push(parentId);
      parentId = byId.get(parentId)?.parentId ?? null;
    }
    if (ancestors.length === 0) return;
    setExpanded((current) => {
      if (ancestors.every((id) => current.has(id))) return current;
      return new Set([...current, ...ancestors]);
    });
  }, [selectedId]);

  // Keep the selected row in view. Wait a frame so expanded ancestors have rendered.
  useEffect(() => {
    if (selectedId === null) return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector(`[data-page-id="${selectedId}"]`)
        ?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);

  const setExpandedFor = (id: number, value: boolean) => {
    setExpanded((current) => {
      if (current.has(id) === value) return current;
      const next = new Set(current);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleCreateChild = (parentId: number) => {
    setExpandedFor(parentId, true);
    onCreate(parentId);
  };

  const handleRenameCommit = (id: number, title: string) => {
    setRenamingId(null);
    const page = pages.find((p) => p.id === id);
    if (page && page.title !== title) onRename(id, title);
  };

  const endDrag = () => {
    setDraggedId(null);
    setDropHint(null);
  };

  const commitMove = (id: number, target: DropTarget) => {
    const page = pagesById.get(id);
    if (!page || (page.parentId === target.parentId && page.position === target.position)) return;
    onMove(id, target.parentId, target.position);
  };

  const canDropOn = (targetId: number) =>
    draggedId !== null && !isInSubtree(pagesById, draggedId, targetId);

  /** Files dragged from outside the app, such as from the file explorer. */
  const isFileDrag = (event: DragEvent<HTMLElement>) =>
    draggedId === null && event.dataTransfer.types.includes("Files");

  const handleRowDragOver = (event: DragEvent<HTMLElement>, page: PageSummary) => {
    // Files dropped on a page become its subpages.
    if (isFileDrag(event)) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      if (dropHint?.id !== page.id || dropHint.zone !== "inside") setDropHint({ id: page.id, zone: "inside" });
      return;
    }
    if (!canDropOn(page.id)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const zone = zoneFromPointer(event);
    if (dropHint?.id !== page.id || dropHint.zone !== zone) setDropHint({ id: page.id, zone });
  };

  const handleRowDrop = (event: DragEvent<HTMLElement>, page: PageSummary) => {
    event.preventDefault();
    event.stopPropagation();
    if (isFileDrag(event)) {
      setExpandedFor(page.id, true);
      onDropFiles([...event.dataTransfer.files], page.id);
      endDrag();
      return;
    }
    if (draggedId !== null && canDropOn(page.id)) {
      const zone = zoneFromPointer(event);
      if (zone === "inside") setExpandedFor(page.id, true);
      commitMove(draggedId, resolveDrop(children, draggedId, page, zone));
    }
    endDrag();
  };

  // Dropping on empty space below the tree moves the page to the end of the root level.
  // Files dropped there become pages at the root level.
  const handleTreeDragOver = (event: DragEvent<HTMLElement>) => {
    const files = isFileDrag(event);
    if (draggedId === null && !files) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = files ? "copy" : "move";
    if (dropHint?.id !== null) setDropHint({ id: null, zone: "after" });
  };

  const handleTreeDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (isFileDrag(event)) {
      onDropFiles([...event.dataTransfer.files], null);
    } else if (draggedId !== null) {
      commitMove(draggedId, { parentId: null, position: endPosition(children, null, draggedId) });
    }
    endDrag();
  };

  const renderLevel = (parentId: ParentId, depth: number) =>
    (treeChildren.get(parentId) ?? []).map((page) => (
      <TreeItem
        key={page.id}
        page={page}
        labels={page.labels.flatMap((id) => labelsById.get(id) ?? [])}
        depth={depth}
        childrenMap={treeChildren}
        // While filtering, every branch with a match is open and pages stay put.
        isExpanded={filtering || expanded.has(page.id)}
        isFiltering={filtering}
        isContext={filtering && !matches.has(page.id)}
        isSelected={page.id === selectedId}
        isRenaming={page.id === renamingId}
        onToggle={() => setExpandedFor(page.id, !expanded.has(page.id))}
        onSelect={(newTab) => onSelect(page.id, newTab)}
        onCreateChild={() => handleCreateChild(page.id)}
        onStartRename={() => (page.locked ? onUnlock() : setRenamingId(page.id))}
        onRenameCommit={(title) => handleRenameCommit(page.id, title)}
        onRenameCancel={() => setRenamingId(null)}
        onDelete={() => onDelete(page.id)}
        isMenuOpen={rowMenu?.pageId === page.id}
        onOpenMenu={(x, y) => setRowMenu({ pageId: page.id, x, y })}
        dropZone={dropHint?.id === page.id ? dropHint.zone : null}
        isDragging={page.id === draggedId}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(page.id));
          setDraggedId(page.id);
        }}
        onDragOver={(event) => handleRowDragOver(event, page)}
        onDrop={(event) => handleRowDrop(event, page)}
        onDragEnd={endDrag}
        renderChildren={() => renderLevel(page.id, depth + 1)}
      />
    ));

  return (
    <aside className="sidebar">
      {/* Everything but the footer scrolls, so Trash and Settings stay in view. */}
      <div className="sidebar-scroll">
        <div className="sidebar-top">
          <div className="sidebar-top-main">{header}</div>
          <button
            type="button"
            className="icon-button"
            onClick={onCollapse}
            aria-label={t("collapseSidebar")}
            title={`${t("collapseSidebar")} (${SIDEBAR_SHORTCUT_LABEL})`}
          >
            <PanelLeftIcon />
          </button>
        </div>
        <button type="button" className="sidebar-search" onClick={onSearch} data-tour="search">
          <SearchIcon />
          <span className="sidebar-search-label">{t("search")}</span>
          <kbd>{SEARCH_SHORTCUT_LABEL}</kbd>
        </button>
        <button
          type="button"
          className={homeSelected ? "sidebar-home selected" : "sidebar-home"}
          aria-current={homeSelected ? "page" : undefined}
          onClick={onHome}
        >
          <HomeIcon />
          {t("home")}
        </button>
        <button
          type="button"
          className={calendarOpen ? "sidebar-home sidebar-calendar selected" : "sidebar-home sidebar-calendar"}
          aria-current={calendarOpen ? "page" : undefined}
          onClick={onCalendar}
          data-tour="calendar"
        >
          <CalendarIcon />
          {t("calendar")}
        </button>
        <div className="sidebar-header" data-tour="pages">
          <span className="sidebar-heading">{t("pagesHeading")}</span>
          <span className="sidebar-header-actions">
            {labels.length > 0 && (
              <LabelFilterButton
                labels={labels}
                selected={filterLabels.map((label) => label.id)}
                onChange={setLabelFilter}
                editing={labelEditing}
              />
            )}
            <button
              type="button"
              className="icon-button"
              onClick={() => onCreate(null)}
              aria-label={t("newPage")}
              title={t("newPage")}
            >
              <PlusIcon />
            </button>
          </span>
        </div>
        {filtering && (
          <ActiveLabelFilter
            labels={filterLabels}
            onRemove={(id) => setLabelFilter((current) => current.filter((other) => other !== id))}
            onClear={() => setLabelFilter([])}
          />
        )}
        {filtering && matches.size === 0 && (
          <p className="label-filter-empty">{t("labelFilterEmpty")}</p>
        )}
        <ul
          className={dropHint?.id === null ? "page-tree drop-root" : "page-tree"}
          role="tree"
          onDragOver={handleTreeDragOver}
          onDrop={handleTreeDrop}
          onDragLeave={(event) => {
            // Files dragged out of the sidebar: forget where they would go.
            if (draggedId === null && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDropHint(null);
            }
          }}
        >
          {renderLevel(null, 0)}
        </ul>
        {rowMenu && (
          <ContextMenu
            x={rowMenu.x}
            y={rowMenu.y}
            onClose={closeRowMenu}
            entries={[
              {
                label: t("openInNewTab"),
                icon: <TabIcon />,
                onSelect: () => onSelect(rowMenu.pageId, true),
              },
              "separator",
              ...(rowMenuPage?.locked
                ? [{ label: t("vaultUnlock"), icon: <LockIcon />, onSelect: onUnlock }]
                : [
                    {
                      label: t("addSubpage"),
                      icon: <PlusIcon />,
                      onSelect: () => handleCreateChild(rowMenu.pageId),
                    },
                    {
                      label: t("rename"),
                      icon: <PencilIcon />,
                      onSelect: () => setRenamingId(rowMenu.pageId),
                    },
                  ]),
              {
                label: t("moveTo"),
                icon: <MoveIcon />,
                onSelect: () => onMoveTo(rowMenu.pageId),
              },
              {
                label: t(rowMenuFavorite ? "removePageFavorite" : "addPageFavorite"),
                icon: <StarIcon filled={rowMenuFavorite} />,
                onSelect: () => onToggleFavorite(rowMenu.pageId, !rowMenuFavorite),
              },
              ...(rowMenuPrivacy
                ? [
                    {
                      label: t(rowMenuPrivacy.on ? "removeProtection" : "makePagePrivate"),
                      icon: <LockIcon />,
                      onSelect: rowMenuPrivacy.toggle,
                    },
                  ]
                : []),
              "separator",
              {
                label: t("moveToTrash"),
                icon: <TrashIcon />,
                danger: true,
                onSelect: () => onDelete(rowMenu.pageId),
              },
            ]}
          />
        )}
      </div>
      {footer}
    </aside>
  );
}

interface TreeItemProps {
  page: PageSummary;
  /** The tree is filtered by labels: branches cannot fold and pages cannot be dragged. */
  isFiltering: boolean;
  /** Shown only as the ancestor of a page that matches the filter. */
  isContext: boolean;
  /** The page's labels. */
  labels: Label[];
  depth: number;
  childrenMap: ChildrenMap;
  isExpanded: boolean;
  isSelected: boolean;
  isRenaming: boolean;
  onToggle: () => void;
  onSelect: (newTab: boolean) => void;
  onCreateChild: () => void;
  onStartRename: () => void;
  onRenameCommit: (title: string) => void;
  onRenameCancel: () => void;
  onDelete: () => void;
  isMenuOpen: boolean;
  /** Opens the row menu at viewport coordinates. */
  onOpenMenu: (x: number, y: number) => void;
  dropZone: DropZone | null;
  isDragging: boolean;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  renderChildren: () => ReactNode;
}

function TreeItem(props: TreeItemProps) {
  const { page, labels, depth, childrenMap, isExpanded, isSelected, isRenaming } = props;
  const hasChildren = (childrenMap.get(page.id)?.length ?? 0) > 0;
  const label = page.title || t("untitledPage");
  // Pages with labels show them in a card on hover, instead of the plain tooltip.
  const hoverCard = useHoverCard();
  const rowClass = [
    "tree-row",
    isSelected && "selected",
    props.isContext && "context",
    props.isMenuOpen && "menu-open",
    props.isDragging && "dragging",
    props.dropZone && `drop-${props.dropZone}`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <li role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined} aria-selected={isSelected}>
      <div
        className={rowClass}
        data-page-id={page.id}
        style={{ paddingLeft: 4 + depth * 16 }}
        draggable={!isRenaming && !props.isFiltering}
        onDragStart={(event) => {
          hoverCard.hide();
          props.onDragStart(event);
        }}
        onDragOver={props.onDragOver}
        onDrop={props.onDrop}
        onDragEnd={props.onDragEnd}
        onContextMenu={(event) => {
          if (isRenaming) return;
          event.preventDefault();
          props.onOpenMenu(event.clientX, event.clientY);
        }}
      >
        <button
          type="button"
          className="tree-toggle"
          style={{ visibility: hasChildren && !props.isFiltering ? "visible" : "hidden" }}
          onClick={props.onToggle}
          aria-label={isExpanded ? t("collapse") : t("expand")}
        >
          <ChevronIcon expanded={isExpanded} />
        </button>

        {isRenaming ? (
          <RenameInput
            initialValue={page.title}
            onCommit={props.onRenameCommit}
            onCancel={props.onRenameCancel}
          />
        ) : (
          <button
            type="button"
            className="tree-label"
            onClick={(event) => props.onSelect(event.ctrlKey || event.metaKey)}
            onAuxClick={(event) => {
              if (event.button === 1) props.onSelect(true);
            }}
            onDoubleClick={props.onStartRename}
            onMouseEnter={(event) => {
              if (labels.length > 0) hoverCard.show(event.currentTarget);
            }}
            onMouseLeave={hoverCard.hide}
            onMouseDown={(event) => {
              hoverCard.hide();
              // The middle button would start the webview's autoscroll.
              if (event.button === 1) event.preventDefault();
            }}
            title={labels.length > 0 ? undefined : label}
          >
            <PageGlyph icon={page.icon} />
            <span className="tree-label-text">{label}</span>
            {page.private && (
              <span className="tree-lock" title={t("privatePage")}>
                <LockIcon />
              </span>
            )}
            <LabelDots labels={labels} />
          </button>
        )}
        {hoverCard.anchor && !isRenaming && labels.length > 0 && (
          <PageHoverCard anchor={hoverCard.anchor} title={label} icon={page.icon} labels={labels} />
        )}

        {!isRenaming && (
          <span className="tree-actions">
            <button type="button" onClick={props.onCreateChild} aria-label={t("addSubpage")} title={t("addSubpage")}>
              <PlusIcon />
            </button>
            <button
              type="button"
              aria-label={t("pageActions")}
              title={t("pageActions")}
              aria-haspopup="menu"
              aria-expanded={props.isMenuOpen}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                props.onOpenMenu(rect.left, rect.bottom + 4);
              }}
            >
              <DotsIcon />
            </button>
          </span>
        )}
      </div>

      {hasChildren && isExpanded && <ul role="group">{props.renderChildren()}</ul>}
    </li>
  );
}

interface RenameInputProps {
  initialValue: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

function RenameInput({ initialValue, onCommit, onCancel }: RenameInputProps) {
  const [value, setValue] = useState(initialValue);
  // Enter or Escape unmounts the input, which also fires blur: handle only the first.
  const doneRef = useRef(false);
  const finish = (action: () => void) => {
    if (doneRef.current) return;
    doneRef.current = true;
    action();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(() => onCommit(value));
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(onCancel);
    }
  };

  return (
    <input
      className="input tree-rename"
      value={value}
      placeholder={t("untitledPage")}
      aria-label={t("rename")}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={() => finish(() => onCommit(value))}
    />
  );
}
