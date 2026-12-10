// "Shuffle" on the start screen: a new order and new sizes at random, keeping
// only arrangements that fill the grid without holes.

import { clampSize, type HomeLayout, type Widget, type WidgetKind } from "./layout";

type Size = readonly [w: number, h: number];

/** Sizes that suit each kind of widget, to pick from at random. */
const SIZES: Record<WidgetKind, readonly Size[]> = {
  greeting: [[2, 1], [3, 1], [1, 1], [4, 1]],
  clock: [[1, 1], [2, 1], [1, 2], [2, 2]],
  recent: [[2, 2], [1, 2], [2, 1], [1, 3], [2, 3]],
  favorites: [[1, 2], [2, 1], [2, 2], [1, 1]],
  labelPages: [[1, 2], [2, 2], [1, 1], [2, 1]],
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
  activity: [[2, 1], [3, 1], [4, 1], [2, 2]],
  onThisDay: [[1, 2], [2, 2], [1, 3]],
  pet: [[1, 2], [1, 1], [2, 2]],
  mood: [[2, 1], [1, 1], [1, 2], [2, 2]],
  habits: [[2, 2], [1, 2], [2, 3]],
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
  // Not arranged by hand: at another width it fits again.
  return { ...layout, widgets: best, arranged: false };
}

/** A small seeded random generator (mulberry32): the same widgets always fit the same way. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Sizes a widget may take to fit: those that suit its kind and those next to its own. */
function fitSizes(widget: Widget, columns: number): Size[] {
  const sizes = new Map<string, Size>();
  const add = (w: number, h: number) => {
    const size = clampSize(widget.kind, Math.min(w, columns), h);
    sizes.set(`${size.w}x${size.h}`, [size.w, size.h]);
  };
  add(widget.w, widget.h);
  for (const [w, h] of SIZES[widget.kind]) add(w, h);
  for (const [dw, dh] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [2, 0]]) add(widget.w + dw, widget.h + dh);
  return [...sizes.values()];
}

const fitted = new Map<string, Widget[]>();
const FIT_CACHE_LIMIT = 50;

/**
 * The widgets in the same order, at sizes that fill a grid of `columns`
 * without holes, as close to their own sizes as can be. Used for layouts the
 * user has not arranged by hand (the default, a shuffle), so they suit any
 * width. The same widgets and columns always give the same sizes.
 */
export function fitWidgets(widgets: readonly Widget[], columns: number): Widget[] {
  const key = `${columns}|${widgets.map((w) => `${w.id}:${w.kind}:${w.w}x${w.h}`).join(",")}`;
  const cached = fitted.get(key);
  if (cached) return widgets.map((widget, i) => ({ ...widget, w: cached[i].w, h: cached[i].h }));

  const random = seeded(hash(key));
  const options = widgets.map((widget) => fitSizes(widget, columns));
  const own = widgets.map((widget) => clampSize(widget.kind, Math.min(widget.w, columns), widget.h));
  const score = (sizes: { w: number; h: number }[]) =>
    holes(sizes, columns) * 100 +
    sizes.reduce((sum, size, i) => sum + Math.abs(size.w - own[i].w) + Math.abs(size.h - own[i].h), 0);
  let best = own;
  let bestScore = score(own);
  for (let attempt = 0; attempt < ATTEMPTS && bestScore > 0; attempt++) {
    // Each attempt changes some widgets only, so most keep their own size.
    const change = random() * 0.6 + 0.2;
    const sizes = own.map((size, i) => {
      if (random() > change) return size;
      const [w, h] = options[i][Math.floor(random() * options[i].length)];
      return { w, h };
    });
    const value = score(sizes);
    if (value < bestScore) {
      best = sizes;
      bestScore = value;
    }
  }
  if (fitted.size >= FIT_CACHE_LIMIT) fitted.clear();
  fitted.set(key, best.map(({ w, h }) => ({ w, h }) as Widget));
  return widgets.map((widget, i) => ({ ...widget, w: best[i].w, h: best[i].h }));
}
