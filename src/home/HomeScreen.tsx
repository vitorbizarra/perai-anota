import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { format, t } from "../i18n";
import { PageMenu } from "../editor/PageMenu";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CloseIcon,
  FullWidthIcon,
  LayoutIcon,
  PlusIcon,
  RefreshIcon,
  ResizeIcon,
  ShuffleIcon,
  UndoIcon,
} from "../sidebar/icons";
import { useConfirm } from "../ui/confirm";
import type { Notice } from "../ui/Toast";
import {
  GRID_COLUMNS,
  MAX_COLUMNS,
  clampSize,
  createWidget,
  useHomeLayout,
  type HomeLayout,
  type Widget,
  type WidgetKind,
} from "./layout";
import { fitWidgets, shuffleLayout } from "./shuffle";
import { WidgetGallery } from "./WidgetGallery";
import { WIDGET_INFO } from "./widgetCatalog";
import type { HomeContext } from "./widgetTypes";
import { WIDGET_COMPONENTS } from "./widgets";
import { useGridFlip } from "./useGridFlip";
import { IS_MOBILE, useNarrow } from "../platform";

/** Height of a grid row and the space between cells, in pixels; App.css uses the same. */
const ROW_HEIGHT = 132;
/**
 * On a phone the widgets stack in one column, at most this many rows tall,
 * so a tall widget never fills the screen with empty space.
 */
const MOBILE_MAX_ROWS = 3;
const GAP = 12;
/** Narrowest a column gets before the grid shows one column less (two at least). */
const MIN_COLUMN_WIDTH = 220;
/** How far the pointer moves before a press on a widget becomes a drag. */
const DRAG_THRESHOLD = 4;
/** How long widgets glide after swapping places; a little more than `useGridFlip`'s animation. */
const SWAP_SETTLE_MS = 260;

interface HomeScreenProps extends HomeContext {
  onNotice: (notice: Notice) => void;
}

/** A widget being dragged: where it was grabbed and where the pointer is. */
interface Drag {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  /** Where in the widget it was grabbed. */
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  x: number;
  y: number;
  /** Past the threshold: the widget follows the pointer. */
  active: boolean;
  /** The widget it last swapped places with, so it does not swap back and forth. */
  lastTarget: string | null;
  /** When it last swapped places, from `performance.now()`. */
  swappedAt: number;
}

interface Resize {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  w: number;
  h: number;
  /** Width of a column plus the gap, at the time of the press. */
  columnStep: number;
  /** The widget's size on screen at the time of the press, in pixels. */
  width: number;
  height: number;
}

/** The outline that follows the pointer while resizing, in pixels. */
interface ResizePreview {
  id: string;
  width: number;
  height: number;
}

/** Moves a widget to where another one is. */
function moveWidget(layout: HomeLayout, id: string, targetId: string): HomeLayout {
  const widgets = [...layout.widgets];
  const from = widgets.findIndex((w) => w.id === id);
  const to = widgets.findIndex((w) => w.id === targetId);
  if (from < 0 || to < 0 || from === to) return layout;
  const [widget] = widgets.splice(from, 1);
  widgets.splice(to, 0, widget);
  return { ...layout, widgets };
}

function moveWidgetBy(layout: HomeLayout, id: string, delta: number): HomeLayout {
  const index = layout.widgets.findIndex((w) => w.id === id);
  const target = layout.widgets[index + delta];
  return target ? moveWidget(layout, id, target.id) : layout;
}

function patchWidget(layout: HomeLayout, id: string, patch: Partial<Widget>): HomeLayout {
  return { ...layout, widgets: layout.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)) };
}

function resizeWidget(layout: HomeLayout, id: string, w: number, h: number): HomeLayout {
  const widget = layout.widgets.find((item) => item.id === id);
  if (!widget) return layout;
  const size = clampSize(widget.kind, w, h);
  if (size.w === widget.w && size.h === widget.h) return layout;
  return patchWidget(layout, id, size);
}

/** The start screen: a grid of widgets the user arranges, per workspace. */
export function HomeScreen(props: HomeScreenProps) {
  const narrow = useNarrow();
  const { workspaceId, onError, onNotice } = props;
  const [layout, update, reset] = useHomeLayout(workspaceId, onError);
  const [editing, setEditing] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(GRID_COLUMNS);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const resizeRef = useRef<Resize | null>(null);
  const [resizePreview, setResizePreview] = useState<ResizePreview | null>(null);
  const resizingId = resizePreview?.id ?? null;
  /** A widget just added, to bring into view once it is on the grid. */
  const addedId = useRef<string | null>(null);
  const confirm = useConfirm();
  useGridFlip(grid, layout);
  const fullWidth = layout?.fullWidth === true;
  /** The widgets at the sizes shown: their own once arranged by hand, else fitted to the columns. */
  const shown = layout ? (layout.arranged ? layout.widgets : fitWidgets(layout.widgets, columns)) : [];

  /**
   * Moving or resizing by hand: from then on the layout keeps its sizes, so
   * it starts from the sizes on screen.
   */
  const arrange = useCallback(
    (change: (layout: HomeLayout) => HomeLayout) =>
      update((current) =>
        change(current.arranged ? current : { ...current, widgets: fitWidgets(current.widgets, columns), arranged: true }),
      ),
    [update, columns],
  );

  // Each workspace opens with its own layout, not being arranged.
  useEffect(() => {
    setEditing(false);
    setGalleryOpen(false);
  }, [workspaceId]);

  useLayoutEffect(() => {
    if (!grid) return;
    const observer = new ResizeObserver(([entry]) => {
      const fit = Math.floor((entry.contentRect.width + GAP) / (MIN_COLUMN_WIDTH + GAP));
      setColumns(narrow ? 1 : Math.max(2, Math.min(fullWidth ? MAX_COLUMNS : GRID_COLUMNS, fit)));
    });
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid, fullWidth, narrow]);

  useEffect(() => {
    const id = addedId.current;
    if (!id || !grid) return;
    const element = grid.querySelector<HTMLElement>(`[data-widget-id="${id}"]`);
    if (!element) return;
    addedId.current = null;
    element.scrollIntoView({ block: "nearest", behavior: "smooth" });
    element.focus({ preventScroll: true });
  }, [layout, grid]);

  // Escape finishes arranging, unless a dialog is open above.
  useEffect(() => {
    if (!editing || galleryOpen) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector(".modal-backdrop")) setEditing(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editing, galleryOpen]);

  const removeWidget = useCallback(
    (id: string) => {
      if (!layout) return;
      const index = layout.widgets.findIndex((w) => w.id === id);
      const widget = layout.widgets[index];
      if (!widget) return;
      update((current) => ({ ...current, widgets: current.widgets.filter((w) => w.id !== id) }));
      onNotice({
        kind: "info",
        text: format("widgetRemoved", { widget: t(WIDGET_INFO[widget.kind].title) }),
        action: {
          label: t("undo"),
          icon: <UndoIcon />,
          onAction: () =>
            update((current) => {
              if (current.widgets.some((w) => w.id === id)) return current;
              const widgets = [...current.widgets];
              widgets.splice(Math.min(index, widgets.length), 0, widget);
              return { ...current, widgets };
            }),
        },
      });
    },
    [layout, update, onNotice],
  );

  const addWidget = (kind: WidgetKind) => {
    const widget = createWidget(kind);
    addedId.current = widget.id;
    update((current) => ({ ...current, widgets: [...current.widgets, widget] }));
    setGalleryOpen(false);
    setEditing(true);
  };

  const handleReset = async () => {
    const ok = await confirm({
      title: t("homeResetLayoutTitle"),
      description: t("homeResetLayoutDescription"),
      confirmLabel: t("homeResetLayout"),
      confirmIcon: <RefreshIcon />,
    });
    if (ok) reset();
  };

  // --- Dragging a widget to another place -----------------------------------------

  const handlePointerDown = (event: PointerEvent<HTMLElement>, id: string) => {
    // On a phone a finger on a widget scrolls the page; the arrows move it.
    if (!editing || IS_MOBILE || event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, input, textarea")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const next: Drag = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      x: event.clientX,
      y: event.clientY,
      active: false,
      lastTarget: null,
      swappedAt: 0,
    };
    dragRef.current = next;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
    if (!current.active && moved < DRAG_THRESHOLD) return;
    const next: Drag = { ...current, x: event.clientX, y: event.clientY, active: true };
    // The widget under the pointer, other than the one dragged, takes its place.
    // Right after a swap the widgets are still gliding: one passing under the
    // pointer would swap back, so wait until they settle.
    if (performance.now() - current.swappedAt >= SWAP_SETTLE_MS) {
      const over = document
        .elementsFromPoint(event.clientX, event.clientY)
        .map((element) => element.closest<HTMLElement>("[data-widget-id]"))
        .find((element) => element && element.dataset.widgetId !== current.id);
      const targetId = over?.dataset.widgetId ?? null;
      if (targetId && targetId !== current.lastTarget) {
        arrange((layout) => moveWidget(layout, current.id, targetId));
        next.swappedAt = performance.now();
      }
      next.lastTarget = targetId;
    }
    dragRef.current = next;
    setDrag(next);
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDrag(null);
  };

  // --- Resizing from the corner handle --------------------------------------------

  const handleResizeDown = (event: PointerEvent<HTMLElement>, widget: Widget) => {
    if (event.button !== 0 || !grid) return;
    event.stopPropagation();
    const width = grid.getBoundingClientRect().width;
    const card = event.currentTarget.closest<HTMLElement>("[data-widget-id]")!.getBoundingClientRect();
    resizeRef.current = {
      id: widget.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      w: Math.min(widget.w, columns),
      h: widget.h,
      columnStep: (width - GAP * (columns - 1)) / columns + GAP,
      width: card.width,
      height: card.height,
    };
    setResizePreview({ id: widget.id, width: card.width, height: card.height });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleResizeMove = (event: PointerEvent<HTMLElement>) => {
    const current = resizeRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    const w = current.w + Math.round(dx / current.columnStep);
    const h = current.h + Math.round(dy / (ROW_HEIGHT + GAP));
    arrange((layout) => resizeWidget(layout, current.id, Math.min(w, columns), h));
    setResizePreview({
      id: current.id,
      width: Math.max(current.columnStep - GAP, current.width + dx),
      height: Math.max(ROW_HEIGHT, current.height + dy),
    });
  };

  const endResize = (event: PointerEvent<HTMLElement>) => {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    setResizePreview(null);
  };

  /** Arrows move a widget among the others; with Shift they resize it; Delete removes it. */
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>, widget: Widget) => {
    if (!editing || event.target !== event.currentTarget) return;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      if (!event.shiftKey) {
        arrange((layout) => moveWidgetBy(layout, widget.id, step));
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        arrange((layout) => resizeWidget(layout, widget.id, Math.min(widget.w, columns) + step, widget.h));
      } else {
        arrange((layout) => resizeWidget(layout, widget.id, widget.w, widget.h + step));
      }
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeWidget(widget.id);
    }
  };

  const dragged = drag?.active ? layout?.widgets.find((w) => w.id === drag.id) : undefined;

  return (
    <div className="empty-state home-screen">
      <div className={fullWidth ? "home full-width" : "home"}>
        <div className={editing ? "home-toolbar editing" : "home-toolbar"}>
          {editing ? (
            <>
              <span className="home-toolbar-hint settings-description">
                {t(IS_MOBILE ? "homeEditHintMobile" : "homeEditHint")}
              </span>
              <button type="button" className="button" onClick={() => void handleReset()}>
                <RefreshIcon />
                {t("homeResetLayout")}
              </button>
              <button
                type="button"
                className="button"
                onClick={() => update((current) => shuffleLayout(current, columns))}
                disabled={!layout || layout.widgets.length < 2}
                title={t("homeShuffleHint")}
              >
                <ShuffleIcon />
                {t("homeShuffle")}
              </button>
              <button type="button" className="button" onClick={() => setGalleryOpen(true)}>
                <PlusIcon />
                {t("widgetAdd")}
              </button>
              <button type="button" className="button primary" onClick={() => setEditing(false)}>
                <CheckIcon />
                {t("homeEditDone")}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="button home-customize" onClick={() => setEditing(true)}>
                <LayoutIcon />
                {t("homeCustomize")}
              </button>
              <PageMenu
                items={[
                  {
                    section: "menuSectionView",
                    label: "fullWidth",
                    icon: <FullWidthIcon />,
                    checked: fullWidth,
                    onSelect: () => update((current) => ({ ...current, fullWidth: !fullWidth })),
                  },
                ]}
              />
            </>
          )}
        </div>

        {layout && layout.widgets.length === 0 && (
          <div className="home-empty-layout">
            <span className="icon-tile">
              <LayoutIcon />
            </span>
            <strong>{t("homeEmptyTitle")}</strong>
            <p className="settings-description">{t("homeEmptyDescription")}</p>
            <button type="button" className="button primary" onClick={() => setGalleryOpen(true)}>
              <PlusIcon />
              {t("widgetAdd")}
            </button>
          </div>
        )}

        {layout && layout.widgets.length > 0 && (
          <div
            ref={setGrid}
            className={editing ? "home-grid editing" : "home-grid"}
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {shown.map((widget) => {
              const Component = WIDGET_COMPONENTS[widget.kind];
              const info = WIDGET_INFO[widget.kind];
              const w = Math.min(widget.w, columns);
              const classes = ["widget", `widget-kind-${widget.kind}`];
              if (drag?.active && drag.id === widget.id) classes.push("dragging");
              if (resizingId === widget.id) classes.push("resizing");
              return (
                <section
                  key={widget.id}
                  data-widget-id={widget.id}
                  data-tour={widget.kind === "templates" ? "templates" : undefined}
                  className={classes.join(" ")}
                  style={{
                    gridColumn: `span ${w}`,
                    gridRow: `span ${narrow ? Math.min(widget.h, MOBILE_MAX_ROWS) : widget.h}`,
                  }}
                  tabIndex={editing ? 0 : undefined}
                  aria-label={editing ? format("widgetPosition", { widget: t(info.title), w: String(w), h: String(widget.h) }) : undefined}
                  onPointerDown={(event) => handlePointerDown(event, widget.id)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={(event) => handleKeyDown(event, widget)}
                >
                  <div className="widget-body" inert={editing}>
                    <Component
                      widget={widget}
                      context={props}
                      editing={editing}
                      onChange={(patch) => update((current) => patchWidget(current, widget.id, patch))}
                    />
                  </div>
                  {editing && (
                    <>
                      <button
                        type="button"
                        className="widget-remove"
                        onClick={() => removeWidget(widget.id)}
                        aria-label={format("widgetRemove", { widget: t(info.title) })}
                        title={format("widgetRemove", { widget: t(info.title) })}
                      >
                        <CloseIcon />
                      </button>
                      {IS_MOBILE ? (
                        <span className="widget-reorder">
                          <button
                            type="button"
                            onClick={() => arrange((layout) => moveWidgetBy(layout, widget.id, -1))}
                            aria-label={format("widgetMoveUp", { widget: t(info.title) })}
                            title={format("widgetMoveUp", { widget: t(info.title) })}
                          >
                            <ArrowUpIcon />
                          </button>
                          <button
                            type="button"
                            onClick={() => arrange((layout) => moveWidgetBy(layout, widget.id, 1))}
                            aria-label={format("widgetMoveDown", { widget: t(info.title) })}
                            title={format("widgetMoveDown", { widget: t(info.title) })}
                          >
                            <ArrowDownIcon />
                          </button>
                        </span>
                      ) : (
                        <span
                          className="widget-resize"
                          role="presentation"
                          title={t("widgetResize")}
                          onPointerDown={(event) => handleResizeDown(event, widget)}
                          onPointerMove={handleResizeMove}
                          onPointerUp={endResize}
                          onPointerCancel={endResize}
                        >
                          <ResizeIcon />
                        </span>
                      )}
                      {resizePreview?.id === widget.id && (
                        <>
                          <span
                            className="widget-resize-preview"
                            style={{ width: resizePreview.width, height: resizePreview.height }}
                          >
                            <span className="widget-size" aria-live="polite">
                              {w} × {widget.h}
                            </span>
                          </span>
                        </>
                      )}
                    </>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {drag && dragged && (
        <div
          className="widget-ghost"
          style={{
            left: drag.x - drag.offsetX,
            top: drag.y - drag.offsetY,
            width: drag.width,
            height: drag.height,
          }}
          aria-hidden="true"
        >
          <span className="widget-header-icon">{WIDGET_INFO[dragged.kind].icon}</span>
          {t(WIDGET_INFO[dragged.kind].title)}
        </div>
      )}

      {galleryOpen && layout && (
        <WidgetGallery widgets={layout.widgets} onAdd={addWidget} onClose={() => setGalleryOpen(false)} />
      )}
    </div>
  );
}
