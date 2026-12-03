// Animates the start screen's grid when its layout changes: widgets glide to
// their new place and size instead of jumping (the FLIP technique: measure
// First, apply the change, measure the Last place, Invert and Play).

import { useLayoutEffect, useRef } from "react";

const DURATION_MS = 220;
const EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/** Marks our animations, to tell them from the CSS transitions on the same widget. */
const FLIP_ID = "grid-flip";

function measure(grid: HTMLElement): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const element of grid.querySelectorAll<HTMLElement>("[data-widget-id]")) {
    // Includes a running animation: a new change starts from where the widget is seen.
    rects.set(element.dataset.widgetId!, element.getBoundingClientRect());
  }
  return rects;
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Call on every render with the grid and the layout it shows. A new layout
 * object animates every widget from where it was to where it lands; widgets
 * that were not there before fade in. The first layout shows without moving.
 */
export function useGridFlip(grid: HTMLElement | null, layout: unknown): void {
  const shown = useRef(layout);
  const before = useRef<Map<string, DOMRect> | null>(null);

  // Rendering a new layout: the DOM still shows the old one, so measure it now.
  if (layout !== shown.current) {
    before.current = shown.current && grid ? measure(grid) : null;
    shown.current = layout;
  }

  useLayoutEffect(() => {
    const first = before.current;
    before.current = null;
    if (!first || !grid || reducedMotion()) return;
    for (const element of grid.querySelectorAll<HTMLElement>("[data-widget-id]")) {
      for (const animation of element.getAnimations()) {
        if (animation.id === FLIP_ID) animation.cancel();
      }
      const last = element.getBoundingClientRect();
      const from = first.get(element.dataset.widgetId!);
      let animation: Animation;
      if (!from) {
        animation = element.animate(
          [
            { opacity: 0, transform: "scale(0.96)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: DURATION_MS, easing: EASING },
        );
      } else {
        const dx = from.left - last.left;
        const dy = from.top - last.top;
        const resized = Math.abs(from.width - last.width) > 0.5 || Math.abs(from.height - last.height) > 0.5;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !resized) continue;
        // Width and height animate for real, so the content reflows instead of stretching.
        animation = element.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)`, width: `${from.width}px`, height: `${from.height}px` },
            { transform: "none", width: `${last.width}px`, height: `${last.height}px` },
          ],
          { duration: DURATION_MS, easing: EASING },
        );
      }
      animation.id = FLIP_ID;
    }
  }, [grid, layout]);
}
