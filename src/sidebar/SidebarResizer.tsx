import { useEffect, useState, type KeyboardEvent, type PointerEvent } from "react";

import { t } from "../i18n";

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 260;
const WIDTH_STORAGE_KEY = "perai-anota.sidebar.width";
/** How far one arrow key press moves the edge. */
const KEYBOARD_STEP = 16;

function clampWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)));
}

/** The sidebar width, remembered between sessions. */
export function useSidebarWidth(): [number, (width: number) => void] {
  const [width, setWidth] = useState(() => {
    const stored = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    return stored > 0 ? clampWidth(stored) : SIDEBAR_DEFAULT_WIDTH;
  });

  useEffect(() => {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(width));
  }, [width]);

  return [width, (next: number) => setWidth(clampWidth(next))];
}

/**
 * The draggable right edge of the sidebar. Arrow keys also move it, and a
 * double click restores the default width.
 */
export function SidebarResizer({
  width,
  onResize,
}: {
  width: number;
  onResize: (width: number) => void;
}) {
  const [dragging, setDragging] = useState(false);

  // Keep the resize cursor and avoid selecting text anywhere while dragging.
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("is-resizing-sidebar");
    return () => document.body.classList.remove("is-resizing-sidebar");
  }, [dragging]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    // The sidebar starts at the window's left edge, so the pointer is the width.
    if (dragging) onResize(event.clientX);
  };

  const stopDragging = () => setDragging(false);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = {
      ArrowLeft: width - KEYBOARD_STEP,
      ArrowRight: width + KEYBOARD_STEP,
      Home: SIDEBAR_MIN_WIDTH,
      End: SIDEBAR_MAX_WIDTH,
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    onResize(steps[event.key]);
  };

  return (
    <div
      className={dragging ? "sidebar-resizer is-dragging" : "sidebar-resizer"}
      style={{ left: width }}
      role="separator"
      aria-orientation="vertical"
      aria-label={t("resizeSidebar")}
      title={t("resizeSidebar")}
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_MIN_WIDTH}
      aria-valuemax={SIDEBAR_MAX_WIDTH}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onLostPointerCapture={stopDragging}
      onDoubleClick={() => onResize(SIDEBAR_DEFAULT_WIDTH)}
      onKeyDown={handleKeyDown}
    />
  );
}
