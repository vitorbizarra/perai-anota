import { savePage } from "../api/pages";
import { extractPlainText } from "./plainText";

export const AUTOSAVE_DELAY_MS = 500;

export interface PageSnapshot {
  title: string;
  /** The BlockNote document (`editor.document`) at the time of the edit. */
  blocks: readonly object[];
}

type ErrorListener = (error: unknown) => void;

/**
 * Debounced, per-page save queue. Saves for the same page run one after
 * another, so a slow save can never overwrite a newer one. Pending edits
 * survive navigation: `flush(id)` writes them immediately and resolves once
 * the database is up to date for that page.
 */
class Autosaver {
  private pending = new Map<number, PageSnapshot>();
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private inflight = new Map<number, Promise<boolean>>();
  private errorListeners = new Set<ErrorListener>();

  schedule(id: number, snapshot: PageSnapshot): void {
    this.pending.set(id, snapshot);
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => void this.flush(id), AUTOSAVE_DELAY_MS),
    );
  }

  /** Writes any pending edit of page `id`. Resolves to false if the save failed. */
  flush(id: number): Promise<boolean> {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const previous = this.inflight.get(id) ?? Promise.resolve(true);
    const snapshot = this.pending.get(id);
    if (!snapshot) return previous;
    this.pending.delete(id);

    const next = previous
      .then(() => this.write(id, snapshot))
      .finally(() => {
        if (this.inflight.get(id) === next) this.inflight.delete(id);
      });
    this.inflight.set(id, next);
    return next;
  }

  /** Writes every pending edit. Resolves to false if any save failed. */
  async flushAll(): Promise<boolean> {
    const ids = new Set([...this.pending.keys(), ...this.inflight.keys()]);
    const results = await Promise.all([...ids].map((id) => this.flush(id)));
    return results.every(Boolean);
  }

  /** True while page `id` has edits not yet written to the database. */
  hasPending(id: number): boolean {
    return this.pending.has(id) || this.inflight.has(id);
  }

  /** Drops pending edits of a page that no longer exists. */
  discard(id: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.pending.delete(id);
  }

  onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  private async write(id: number, snapshot: PageSnapshot): Promise<boolean> {
    try {
      await savePage(
        id,
        snapshot.title,
        JSON.stringify(snapshot.blocks),
        extractPlainText(snapshot.blocks),
      );
      return true;
    } catch (error) {
      // Keep the edit so the next flush retries it, unless a newer one arrived.
      if (!this.pending.has(id)) this.pending.set(id, snapshot);
      for (const listener of this.errorListeners) listener(error);
      return false;
    }
  }
}

export const autosaver = new Autosaver();
