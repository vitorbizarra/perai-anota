import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import type { PageSummary } from "../api/pages";
import { t } from "../i18n";
import { ChevronIcon, PencilIcon, PlusIcon, TrashIcon } from "./icons";
import { buildChildrenMap, type ChildrenMap, type ParentId } from "./tree";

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
  selectedId: number | null;
  onSelect: (id: number) => void;
  onCreate: (parentId: ParentId) => void;
  onRename: (id: number, title: string) => void;
  onDelete: (id: number) => void;
}

export function Sidebar({ pages, selectedId, onSelect, onCreate, onRename, onDelete }: SidebarProps) {
  const children = useMemo(() => buildChildrenMap(pages), [pages]);
  const [expanded, setExpanded] = useState(loadExpanded);
  const [renamingId, setRenamingId] = useState<number | null>(null);

  useEffect(() => {
    localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...expanded]));
  }, [expanded]);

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

  const renderLevel = (parentId: ParentId, depth: number) =>
    (children.get(parentId) ?? []).map((page) => (
      <TreeItem
        key={page.id}
        page={page}
        depth={depth}
        childrenMap={children}
        isExpanded={expanded.has(page.id)}
        isSelected={page.id === selectedId}
        isRenaming={page.id === renamingId}
        onToggle={() => setExpandedFor(page.id, !expanded.has(page.id))}
        onSelect={() => onSelect(page.id)}
        onCreateChild={() => handleCreateChild(page.id)}
        onStartRename={() => setRenamingId(page.id)}
        onRenameCommit={(title) => handleRenameCommit(page.id, title)}
        onRenameCancel={() => setRenamingId(null)}
        onDelete={() => onDelete(page.id)}
        renderChildren={() => renderLevel(page.id, depth + 1)}
      />
    ));

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-heading">{t("pagesHeading")}</span>
        <button type="button" onClick={() => onCreate(null)}>
          {t("newPage")}
        </button>
      </div>
      <ul className="page-tree" role="tree">
        {renderLevel(null, 0)}
      </ul>
    </aside>
  );
}

interface TreeItemProps {
  page: PageSummary;
  depth: number;
  childrenMap: ChildrenMap;
  isExpanded: boolean;
  isSelected: boolean;
  isRenaming: boolean;
  onToggle: () => void;
  onSelect: () => void;
  onCreateChild: () => void;
  onStartRename: () => void;
  onRenameCommit: (title: string) => void;
  onRenameCancel: () => void;
  onDelete: () => void;
  renderChildren: () => ReactNode;
}

function TreeItem(props: TreeItemProps) {
  const { page, depth, childrenMap, isExpanded, isSelected, isRenaming } = props;
  const hasChildren = (childrenMap.get(page.id)?.length ?? 0) > 0;
  const label = page.title || t("untitledPage");

  return (
    <li role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined} aria-selected={isSelected}>
      <div
        className={isSelected ? "tree-row selected" : "tree-row"}
        style={{ paddingLeft: 4 + depth * 16 }}
      >
        <button
          type="button"
          className="tree-toggle"
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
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
            onClick={props.onSelect}
            onDoubleClick={props.onStartRename}
            title={label}
          >
            {label}
          </button>
        )}

        {!isRenaming && (
          <span className="tree-actions">
            <button type="button" onClick={props.onCreateChild} aria-label={t("addSubpage")} title={t("addSubpage")}>
              <PlusIcon />
            </button>
            <button type="button" onClick={props.onStartRename} aria-label={t("rename")} title={t("rename")}>
              <PencilIcon />
            </button>
            <button type="button" onClick={props.onDelete} aria-label={t("delete")} title={t("delete")}>
              <TrashIcon />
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
      className="tree-rename"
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
