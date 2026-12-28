// The start screen's widgets: which ones, in which order and at which size.
// Each workspace has its own layout, saved in the database so it goes along
// with backups; with none saved, the workspace shows the default layout.

import { useCallback, useEffect, useRef, useState } from "react";

import { getHomeLayout, setHomeLayout } from "../api/home";
import { onBeforeLock } from "../vault/vault";

export type WidgetKind =
  | "greeting"
  | "clock"
  | "recent"
  | "favorites"
  | "agenda"
  | "month"
  | "quickNote"
  | "templates"
  | "pinnedPage"
  | "tasks"
  | "checklist"
  | "countdown"
  | "pomodoro"
  | "randomPage"
  | "timeProgress"
  | "holidays"
  | "activity"
  | "onThisDay"
  | "pet"
  | "mood"
  | "habits"
  | "labelPages";

/** An item of a checklist widget. */
export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

/** A habit of a habits widget, with the days (YYYY-MM-DD) it was done on. */
export interface Habit {
  id: string;
  name: string;
  days: string[];
}

/** Mood levels, from 1 (bad) to 5 (great). */
export type MoodLevel = 1 | 2 | 3 | 4 | 5;

/** A pomodoro widget's timer. */
export interface PomodoroTimer {
  mode: "focus" | "break";
  /** When it rings, in milliseconds since the epoch; null while paused. */
  endsAt: number | null;
  /** Time left while paused, in milliseconds. */
  remaining: number;
}

/** A widget on the grid. Widgets flow in order, each taking `w` columns and `h` rows. */
export interface Widget {
  id: string;
  kind: WidgetKind;
  w: number;
  h: number;
  /** Pinned page: the page shown. */
  pageId?: number | null;
  /** Label pages: the label whose pages are listed; null until chosen. */
  labelId?: number | null;
  /** Quick note: what it says. */
  text?: string;
  /** Checklist: its items, in order. */
  items?: ChecklistItem[];
  /** Countdown: what it counts down to. Pet: its name. */
  title?: string;
  /** Countdown: the day, YYYY-MM-DD; null until chosen. */
  date?: string | null;
  /** Pomodoro: the timer, kept so it goes on while another page is open. */
  timer?: PomodoroTimer;
  /** Mood: the level chosen each day, by YYYY-MM-DD. */
  moods?: Record<string, MoodLevel>;
  /** Habits: the habits, in order. */
  habits?: Habit[];
}

export interface HomeLayout {
  /** 2 since the clock left the greeting for a widget of its own. */
  version: 2;
  widgets: Widget[];
  /** Spans the window's width, like a page with "Full width", instead of a centered column. */
  fullWidth?: boolean;
  /**
   * Moved or resized by hand: shown at its own sizes. Otherwise (the default,
   * a shuffle) the sizes adapt to the grid's columns so it has no holes.
   */
  arranged?: boolean;
}

/** Columns of the grid at the usual width; a wider grid (full width) has up to MAX_COLUMNS. */
export const GRID_COLUMNS = 4;
export const MAX_COLUMNS = 6;
export const MAX_ROWS = 4;

/** Sizes a kind of widget can take, and whether the screen can hold several. */
export interface WidgetSpec {
  minW: number;
  minH: number;
  defaultW: number;
  defaultH: number;
  /** Several of it make sense, each with its own content. */
  multiple: boolean;
}

export const WIDGET_SPECS: Record<WidgetKind, WidgetSpec> = {
  greeting: { minW: 1, minH: 1, defaultW: 2, defaultH: 1, multiple: false },
  clock: { minW: 1, minH: 1, defaultW: 1, defaultH: 1, multiple: false },
  recent: { minW: 1, minH: 1, defaultW: 2, defaultH: 2, multiple: false },
  favorites: { minW: 1, minH: 1, defaultW: 2, defaultH: 2, multiple: false },
  agenda: { minW: 1, minH: 2, defaultW: 2, defaultH: 2, multiple: false },
  month: { minW: 1, minH: 2, defaultW: 1, defaultH: 2, multiple: false },
  quickNote: { minW: 1, minH: 1, defaultW: 1, defaultH: 2, multiple: true },
  templates: { minW: 1, minH: 2, defaultW: 2, defaultH: 2, multiple: false },
  pinnedPage: { minW: 1, minH: 2, defaultW: 2, defaultH: 2, multiple: true },
  tasks: { minW: 1, minH: 1, defaultW: 2, defaultH: 2, multiple: false },
  checklist: { minW: 1, minH: 2, defaultW: 1, defaultH: 2, multiple: true },
  countdown: { minW: 1, minH: 1, defaultW: 1, defaultH: 1, multiple: true },
  pomodoro: { minW: 1, minH: 1, defaultW: 1, defaultH: 1, multiple: false },
  randomPage: { minW: 1, minH: 2, defaultW: 2, defaultH: 2, multiple: false },
  timeProgress: { minW: 1, minH: 2, defaultW: 1, defaultH: 2, multiple: false },
  holidays: { minW: 1, minH: 1, defaultW: 1, defaultH: 2, multiple: false },
  activity: { minW: 2, minH: 1, defaultW: 2, defaultH: 1, multiple: false },
  onThisDay: { minW: 1, minH: 2, defaultW: 1, defaultH: 2, multiple: false },
  pet: { minW: 1, minH: 1, defaultW: 1, defaultH: 2, multiple: false },
  mood: { minW: 1, minH: 1, defaultW: 2, defaultH: 1, multiple: false },
  habits: { minW: 1, minH: 2, defaultW: 2, defaultH: 2, multiple: true },
  labelPages: { minW: 1, minH: 1, defaultW: 1, defaultH: 2, multiple: true },
};

/** Days of mood and habits kept: older ones are dropped when the widget changes. */
export const MOOD_DAYS_KEPT = 400;
export const HABIT_DAYS_KEPT = 120;

export const FOCUS_MS = 25 * 60_000;
export const BREAK_MS = 5 * 60_000;

/** Order of the kinds in the widget gallery. */
export const WIDGET_KINDS = Object.keys(WIDGET_SPECS) as WidgetKind[];

function isKind(value: unknown): value is WidgetKind {
  return typeof value === "string" && value in WIDGET_SPECS;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The size of a widget kept within what its kind allows. */
export function clampSize(kind: WidgetKind, w: number, h: number): { w: number; h: number } {
  const spec = WIDGET_SPECS[kind];
  return { w: clamp(Math.round(w), spec.minW, MAX_COLUMNS), h: clamp(Math.round(h), spec.minH, MAX_ROWS) };
}

export function newWidgetId(): string {
  return crypto.randomUUID();
}

/** A new widget of a kind, at its default size. */
export function createWidget(kind: WidgetKind): Widget {
  const spec = WIDGET_SPECS[kind];
  const widget: Widget = { id: newWidgetId(), kind, w: spec.defaultW, h: spec.defaultH };
  if (kind === "pinnedPage") widget.pageId = null;
  if (kind === "labelPages") widget.labelId = null;
  if (kind === "quickNote") widget.text = "";
  if (kind === "checklist") widget.items = [];
  if (kind === "countdown") {
    widget.title = "";
    widget.date = null;
  }
  if (kind === "pomodoro") widget.timer = { mode: "focus", endsAt: null, remaining: FOCUS_MS };
  if (kind === "pet") widget.title = "";
  if (kind === "mood") widget.moods = {};
  if (kind === "habits") widget.habits = [];
  return widget;
}

// Before 0.2.0 the start screen could hide its "Recent" and "Templates"
// sections; the default layout leaves out the ones the user hid.
const LEGACY_HIDDEN_KEYS: Partial<Record<WidgetKind, string>> = {
  recent: "perai-anota.home.recentHidden",
  templates: "perai-anota.home.templatesHidden",
};

/**
 * The layout of a workspace that has not changed its start screen: sizes that
 * vary, fitting four columns without holes.
 */
const DEFAULT_WIDGETS: { kind: WidgetKind; w: number; h: number }[] = [
  { kind: "greeting", w: 2, h: 1 },
  { kind: "clock", w: 1, h: 1 },
  { kind: "month", w: 1, h: 2 },
  { kind: "recent", w: 2, h: 2 },
  { kind: "agenda", w: 1, h: 2 },
  { kind: "tasks", w: 1, h: 3 },
  { kind: "templates", w: 3, h: 2 },
];

export function defaultLayout(): HomeLayout {
  return {
    version: 2,
    widgets: DEFAULT_WIDGETS.filter(({ kind }) => {
      const key = LEGACY_HIDDEN_KEYS[kind];
      return !key || localStorage.getItem(key) !== "true";
      // Steady ids: the default fits a width the same way every time it shows.
    }).map(({ kind, w, h }) => ({ ...createWidget(kind), id: `default-${kind}`, w, h })),
  };
}

function parseItems(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: Record<string, unknown>) =>
    typeof item === "object" && item !== null && typeof item.text === "string"
      ? [{ id: typeof item.id === "string" ? item.id : newWidgetId(), text: item.text, done: item.done === true }]
      : [],
  );
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function parseMoods(value: unknown): Record<string, MoodLevel> {
  const moods: Record<string, MoodLevel> = {};
  if (typeof value !== "object" || value === null) return moods;
  for (const [day, level] of Object.entries(value)) {
    if (ISO_DAY.test(day) && typeof level === "number" && [1, 2, 3, 4, 5].includes(level)) {
      moods[day] = level as MoodLevel;
    }
  }
  return moods;
}

function parseHabits(value: unknown): Habit[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((habit: Record<string, unknown>) =>
    typeof habit === "object" && habit !== null && typeof habit.name === "string"
      ? [
          {
            id: typeof habit.id === "string" ? habit.id : newWidgetId(),
            name: habit.name,
            days: Array.isArray(habit.days)
              ? [...new Set(habit.days.filter((day): day is string => typeof day === "string" && ISO_DAY.test(day)))]
              : [],
          },
        ]
      : [],
  );
}

function parseTimer(value: unknown): PomodoroTimer {
  const timer = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const mode = timer.mode === "break" ? "break" : "focus";
  const full = mode === "focus" ? FOCUS_MS : BREAK_MS;
  const remaining = typeof timer.remaining === "number" && timer.remaining >= 0 ? Math.min(timer.remaining, full) : full;
  const endsAt = typeof timer.endsAt === "number" ? timer.endsAt : null;
  return { mode, endsAt, remaining };
}

/** Reads a saved layout, skipping whatever it does not understand. */
export function parseLayout(json: string | null): HomeLayout {
  if (json === null) return defaultLayout();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return defaultLayout();
  }
  const list = (parsed as { widgets?: unknown })?.widgets;
  if (!Array.isArray(list)) return defaultLayout();
  const seen = new Set<string>();
  const widgets: Widget[] = [];
  for (const item of list as Record<string, unknown>[]) {
    if (typeof item !== "object" || item === null || !isKind(item.kind)) continue;
    const id = typeof item.id === "string" && !seen.has(item.id) ? item.id : newWidgetId();
    seen.add(id);
    const size = clampSize(item.kind, Number(item.w) || 1, Number(item.h) || 1);
    const widget: Widget = { id, kind: item.kind, ...size };
    if (item.kind === "pinnedPage") widget.pageId = typeof item.pageId === "number" ? item.pageId : null;
    if (item.kind === "labelPages") widget.labelId = typeof item.labelId === "number" ? item.labelId : null;
    if (item.kind === "quickNote") widget.text = typeof item.text === "string" ? item.text : "";
    if (item.kind === "checklist") widget.items = parseItems(item.items);
    if (item.kind === "countdown") {
      widget.title = typeof item.title === "string" ? item.title : "";
      widget.date = typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : null;
    }
    if (item.kind === "pomodoro") widget.timer = parseTimer(item.timer);
    if (item.kind === "pet") widget.title = typeof item.title === "string" ? item.title : "";
    if (item.kind === "mood") widget.moods = parseMoods(item.moods);
    if (item.kind === "habits") widget.habits = parseHabits(item.habits);
    widgets.push(widget);
  }
  const fullWidth = (parsed as { fullWidth?: unknown }).fullWidth === true;
  const arranged = (parsed as { arranged?: unknown }).arranged === true;
  // Before version 2 the greeting showed the time: give those layouts the
  // clock that left it, next to it, taking a column of the greeting's.
  const greeting = widgets.findIndex((widget) => widget.kind === "greeting");
  if ((parsed as { version?: unknown }).version !== 2 && greeting >= 0 && !widgets.some((w) => w.kind === "clock")) {
    const { w } = widgets[greeting];
    if (w > 1) widgets[greeting] = { ...widgets[greeting], w: w - 1 };
    widgets.splice(greeting + 1, 0, createWidget("clock"));
  }
  return { version: 2, widgets, ...(fullWidth ? { fullWidth } : {}), ...(arranged ? { arranged } : {}) };
}

/** How long typing in a quick note or dragging waits before saving. */
const SAVE_DELAY_MS = 500;

/**
 * The workspace's layout, null while it loads. Changes show at once and are
 * saved shortly after; switching workspaces saves what was pending first.
 */
export function useHomeLayout(
  workspaceId: number,
  onError: (err: unknown) => void,
): [HomeLayout | null, (update: (layout: HomeLayout) => HomeLayout) => void, () => void] {
  const [layout, setLayout] = useState<HomeLayout | null>(null);
  const pending = useRef<{ workspaceId: number; json: string | null } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const save = pending.current;
    pending.current = null;
    if (!save) return Promise.resolve();
    return setHomeLayout(save.workspaceId, save.json).catch((err: unknown) => onErrorRef.current(err));
  }, []);
  // A private workspace's layout cannot be saved once locked.
  useEffect(() => onBeforeLock(flush), [flush]);

  const schedule = useCallback(
    (json: string | null) => {
      pending.current = { workspaceId, json };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
    },
    [workspaceId, flush],
  );

  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    getHomeLayout(workspaceId)
      .then((json) => {
        if (!cancelled) setLayout(parseLayout(json));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        onErrorRef.current(err);
        setLayout(defaultLayout());
      });
    return () => {
      cancelled = true;
      void flush();
    };
  }, [workspaceId, flush]);

  const update = useCallback(
    (change: (layout: HomeLayout) => HomeLayout) => {
      setLayout((current) => {
        if (!current) return current;
        const next = change(current);
        if (next !== current) schedule(JSON.stringify(next));
        return next;
      });
    },
    [schedule],
  );

  /**
   * Back to the default layout, which is not saved: it follows later defaults.
   * Full width is a view option, not part of the arrangement: it stays.
   */
  const reset = useCallback(() => {
    setLayout((current) => {
      const next: HomeLayout = current?.fullWidth ? { ...defaultLayout(), fullWidth: true } : defaultLayout();
      schedule(next.fullWidth ? JSON.stringify(next) : null);
      return next;
    });
  }, [schedule]);

  return [layout, update, reset];
}
