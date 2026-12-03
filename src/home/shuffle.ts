// "Shuffle" on the start screen: a new order and new sizes at random, keeping
// only arrangements that fill the grid without holes.

import { clampSize, type HomeLayout, type Widget, type WidgetKind } from "./layout";

type Size = readonly [w: number, h: number];

/** Sizes that suit each kind of widget, to pick from at random. */
const SIZES: Record<WidgetKind, readonly Size[]> = {
  greeting: [[4, 1], [3, 1], [2, 1], [2, 2]],
  recent: [[2, 2], [1, 2], [2, 1], [1, 3], [2, 3]],
  favorites: [[1, 2], [2, 1], [2, 2], [1, 1]],
  agenda: [[1, 2], [2, 2], [1, 3]],
  month: [[1, 2], [2, 2]],
  quickNote: [[1, 1], [1, 2], [2, 1], [2, 2]],
  templates: [[2, 2], [3, 2], [4, 2], [1, 3]],
  pinnedPage: [[2, 2], [1, 3], [2, 3]],
  tasks: [[1, 2], [2, 2], [1, 3], [2, 1]],
  checklist: [[1, 2], [1, 3], [2, 2]],
  countdown: [[1, 1], [2, 1]],
  pomodoro: [[1, 1], [2, 1]],
  randomPage: [[2, 2], [1, 3], [2, 3]],
  timeProgress: [[1, 2], [2, 2]],
  holidays: [[1, 2], [1, 3], [2, 1]],
};

/** Arrangements tried; a hole-free one usually turns up within the first few dozen. */
const ATTEMPTS = 400;

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

function shuffled<T>(list: readonly T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Empty cells left by placing the widgets in order as CSS grid's
 * `grid-auto-flow: row dense` does: each at the first place it fits,
 * looking from the top left. Counts the cells up to the lowest widget's bottom.
 */
export function holes(widgets: readonly Pick<Widget, "w" | "h">[], columns: number): number {
  const filled: boolean[][] = [];
  const free = (row: number, column: number) => !filled[row]?.[column];
  let bottom = 0;
  let area = 0;
  for (const widget of widgets) {
    const w = Math.min(widget.w, columns);
    area += w * widget.h;
    for (let row = 0; ; row++) {
      const column = Array.from({ length: columns - w + 1 }, (_, c) => c).find((c) => {
        for (let r = row; r < row + widget.h; r++) {
          for (let k = c; k < c + w; k++) if (!free(r, k)) return false;
        }
        return true;
      });
      if (column === undefined) continue;
      for (let r = row; r < row + widget.h; r++) {
        filled[r] ??= [];
        for (let k = column; k < column + w; k++) filled[r][k] = true;
      }
      bottom = Math.max(bottom, row + widget.h);
      break;
    }
  }
  return bottom * columns - area;
}

/**
 * The same widgets in a new order and at new sizes, with the fewest holes
 * found. The greeting stays first, as the top of the screen.
 */
export function shuffleLayout(layout: HomeLayout, columns: number): HomeLayout {
  const first = layout.widgets.filter((widget) => widget.kind === "greeting");
  const rest = layout.widgets.filter((widget) => widget.kind !== "greeting");
  let best: Widget[] = layout.widgets;
  let fewest = Infinity;
  for (let attempt = 0; attempt < ATTEMPTS && fewest > 0; attempt++) {
    const widgets = [...first, ...shuffled(rest)].map((widget) => {
      const [w, h] = pick(SIZES[widget.kind]);
      return { ...widget, ...clampSize(widget.kind, Math.min(w, columns), h) };
    });
    const count = holes(widgets, columns);
    if (count < fewest) {
      fewest = count;
      best = widgets;
    }
  }
  return { ...layout, widgets: best };
}
