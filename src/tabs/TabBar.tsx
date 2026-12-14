import { useState, type DragEvent, type ReactNode } from "react";

import { t } from "../i18n";
import { CalendarIcon, CloseIcon, HomeIcon, PinIcon, PlusIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import { ContextMenu } from "../ui/ContextMenu";
import type { Tab, TabLocation } from "./tabs";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const NEW_TAB_SHORTCUT_LABEL = IS_MAC ? "⌘T" : "Ctrl+T";
export const CLOSE_TAB_SHORTCUT_LABEL = IS_MAC ? "⌘W" : "Ctrl+W";
export const REOPEN_TAB_SHORTCUT_LABEL = IS_MAC ? "⇧⌘T" : "Ctrl+Shift+T";

/** What a tab shows in the bar: the page's icon and title, or the screen's. */
export interface TabLabel {
  title: string;
  /** A page's emoji or image; null shows the plain page icon. */
  icon: string | null;
}

interface TabBarProps {
  tabs: readonly Tab[];
  activeId: number;
  describe: (location: TabLocation) => TabLabel;
  onActivate: (id: number) => void;
  onClose: (id: number) => void;
  onCloseOthers: (id: number) => void;
  onCloseToRight: (id: number) => void;
  onTogglePin: (id: number) => void;
  onReopenClosed: (() => void) | null;
  onNew: () => void;
  /** Moves a tab to `index`, counted among the tabs without it. */
  onMove: (id: number, index: number) => void;
  /** Shown before the tabs, e.g. the button that brings the sidebar back. */
  leading?: ReactNode;
}

function TabGlyph({ location, icon }: { location: TabLocation; icon: string | null }) {
  if (location.kind === "home") {
    return (
      <span className="page-glyph" aria-hidden="true">
        <HomeIcon />
      </span>
    );
  }
  if (location.kind === "calendar") {
    return (
      <span className="page-glyph" aria-hidden="true">
        <CalendarIcon />
      </span>
    );
  }
  return <PageGlyph icon={icon} />;
}

/** The open tabs, above the page. */
export function TabBar(props: TabBarProps) {
  const { tabs, activeId, describe } = props;
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  /** Where the dragged tab would land: before the tab at this index (tabs.length: at the end). */
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const menuTab = menu ? tabs.find((tab) => tab.id === menu.id) : undefined;
  const menuIndex = menuTab ? tabs.indexOf(menuTab) : -1;

  const endDrag = () => {
    setDraggedId(null);
    setDropIndex(null);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>, index: number) => {
    if (draggedId === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const after = event.clientX > rect.left + rect.width / 2;
    setDropIndex(after ? index + 1 : index);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (draggedId !== null && dropIndex !== null) {
      const from = tabs.findIndex((tab) => tab.id === draggedId);
      // Counted without the dragged tab.
      props.onMove(draggedId, dropIndex > from ? dropIndex - 1 : dropIndex);
    }
    endDrag();
  };

  return (
    <div className="tab-bar">
      {props.leading}
      <div
        className="tab-strip"
        role="tablist"
        aria-label={t("tabsLabel")}
        onDragOver={(event) => {
          // Past the last tab: drop at the end.
          if (draggedId === null || event.target !== event.currentTarget) return;
          event.preventDefault();
          setDropIndex(tabs.length);
        }}
        onDrop={handleDrop}
      >
        {tabs.map((tab, index) => {
          const { title, icon } = describe(tab.location);
          const active = tab.id === activeId;
          const className = [
            "tab",
            active && "active",
            tab.pinned && "pinned",
            tab.id === draggedId && "dragging",
            dropIndex === index && "drop-before",
            dropIndex === index + 1 && index === tabs.length - 1 && "drop-after",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div
              key={tab.id}
              className={className}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              title={title}
              draggable
              onClick={() => props.onActivate(tab.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") props.onActivate(tab.id);
              }}
              onMouseDown={(event) => {
                // The middle button would start the webview's autoscroll.
                if (event.button === 1) event.preventDefault();
              }}
              onAuxClick={(event) => {
                if (event.button === 1 && !tab.pinned) props.onClose(tab.id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ id: tab.id, x: event.clientX, y: event.clientY });
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", title);
                setDraggedId(tab.id);
              }}
              onDragOver={(event) => handleDragOver(event, index)}
              onDrop={handleDrop}
              onDragEnd={endDrag}
            >
              <TabGlyph location={tab.location} icon={icon} />
              {!tab.pinned && <span className="tab-title">{title}</span>}
              {!tab.pinned && (
                <button
                  type="button"
                  className="tab-close"
                  aria-label={t("closeTab")}
                  title={`${t("closeTab")} (${CLOSE_TAB_SHORTCUT_LABEL})`}
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onClose(tab.id);
                  }}
                >
                  <CloseIcon />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="icon-button tab-new"
          onClick={props.onNew}
          aria-label={t("newTab")}
          title={`${t("newTab")} (${NEW_TAB_SHORTCUT_LABEL})`}
        >
          <PlusIcon />
        </button>
      </div>
      {menu && menuTab && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={[
            {
              label: t(menuTab.pinned ? "unpinTab" : "pinTab"),
              icon: <PinIcon />,
              onSelect: () => props.onTogglePin(menuTab.id),
            },
            "separator",
            {
              label: t("closeTab"),
              icon: <CloseIcon />,
              disabled: menuTab.pinned,
              onSelect: () => props.onClose(menuTab.id),
            },
            {
              label: t("closeOtherTabs"),
              disabled: !tabs.some((tab) => tab.id !== menuTab.id && !tab.pinned),
              onSelect: () => props.onCloseOthers(menuTab.id),
            },
            {
              label: t("closeTabsToRight"),
              disabled: !tabs.slice(menuIndex + 1).some((tab) => !tab.pinned),
              onSelect: () => props.onCloseToRight(menuTab.id),
            },
            {
              label: `${t("reopenClosedTab")} (${REOPEN_TAB_SHORTCUT_LABEL})`,
              disabled: props.onReopenClosed === null,
              onSelect: () => props.onReopenClosed?.(),
            },
          ]}
        />
      )}
    </div>
  );
}
