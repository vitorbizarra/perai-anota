import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";

import { getPage } from "../api/pages";
import { getPageVersion, listPageVersions, restorePageVersion, type VersionSummary } from "../api/versions";
import { formatTime, useDateFormats } from "../dateFormats";
import { autosaver } from "../editor/autosave";
import { pageToMarkdown } from "../export/markdown";
import { format, locale, t } from "../i18n";
import { ChevronIcon, CloseIcon, HistoryIcon, RestoreIcon } from "../sidebar/icons";
import { countChanges, diffLines, type DiffLine } from "./diff";

interface HistoryDialogProps {
  pageId: number;
  /** Called after a version was put back on the page, to show it. */
  onRestored: () => void;
  onError: (error: unknown) => void;
  onClose: () => void;
}

/** The page as it is now, or one of its versions. */
type Choice = "current" | number;

interface Entry {
  choice: Choice;
  savedAt: number;
}

/** Unchanged lines kept around each change; longer unchanged runs fold. */
const CONTEXT_LINES = 3;

/** "Today", "Yesterday" or the date, with the weekday. */
function dayLabel(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(date, today)) return t("historyToday");
  if (sameDay(date, yesterday)) return t("historyYesterday");
  const label = new Intl.DateTimeFormat(locale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  }).format(date);
  // Portuguese writes the weekday in lowercase; here it starts a label.
  return label.charAt(0).toLocaleUpperCase(locale()) + label.slice(1);
}

/** A version's day and time, for the "Compare with" list. */
function entryLabel(entry: Entry): string {
  if (entry.choice === "current") return t("historyCurrent");
  const date = new Date(entry.savedAt);
  return `${dayLabel(date)}, ${formatTime(date)}`;
}

/** The page's history: its versions, what changed between two of them, and restoring one. */
export function HistoryDialog({ pageId, onRestored, onError, onClose }: HistoryDialogProps) {
  // Re-render the times below when their format changes.
  useDateFormats();
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [current, setCurrent] = useState<{ markdown: string; savedAt: number } | null>(null);
  const [selected, setSelected] = useState<Choice>("current");
  const [compareWith, setCompareWith] = useState<Choice>("current");
  /** Markdown of the versions loaded so far, by id. */
  const [markdown, setMarkdown] = useState<Map<number, string>>(new Map());
  /** Folded runs of unchanged lines the user opened, by their first line. */
  const [unfolded, setUnfolded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // The page as it is on screen, with its last keystrokes.
      await autosaver.flush(pageId);
      const [page, list] = await Promise.all([getPage(pageId), listPageVersions(pageId)]);
      if (cancelled) return;
      setCurrent({ markdown: pageToMarkdown(page.title, page.content), savedAt: page.updatedAt });
      setVersions(list);
      if (list.length > 0) setSelected(list[0].id);
    })().catch(onError);
    return () => {
      cancelled = true;
    };
  }, [pageId, onError]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  const entries = useMemo<Entry[]>(
    () =>
      current && versions
        ? [
            { choice: "current", savedAt: current.savedAt },
            ...versions.map((version) => ({ choice: version.id, savedAt: version.savedAt })),
          ]
        : [],
    [current, versions],
  );

  // Selecting the current page compares it with the latest version.
  const other: Choice =
    compareWith !== selected ? compareWith : selected === "current" ? (versions?.[0]?.id ?? "current") : "current";

  // Load the Markdown of the two versions compared.
  useEffect(() => {
    const missing = [selected, other].filter(
      (choice): choice is number => choice !== "current" && !markdown.has(choice),
    );
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(missing.map((id) => getPageVersion(id)))
      .then((loaded) => {
        if (cancelled) return;
        setMarkdown((previous) => {
          const next = new Map(previous);
          for (const version of loaded) next.set(version.id, pageToMarkdown(version.title, version.content));
          return next;
        });
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [selected, other, markdown, onError]);

  const savedAtOf = (choice: Choice) => entries.find((entry) => entry.choice === choice)?.savedAt ?? 0;
  // Always from the older to the newer, so what was written since shows as added.
  const [older, newer] = savedAtOf(selected) <= savedAtOf(other) ? [selected, other] : [other, selected];
  const olderText = older === "current" ? current?.markdown : markdown.get(older);
  const newerText = newer === "current" ? current?.markdown : markdown.get(newer);

  const lines = useMemo<DiffLine[] | null>(
    () =>
      older !== newer && olderText !== undefined && newerText !== undefined
        ? diffLines(olderText, newerText)
        : null,
    [older, newer, olderText, newerText],
  );

  useEffect(() => setUnfolded(new Set()), [selected, other]);

  const handleRestore = async () => {
    if (selected === "current" || busy) return;
    setBusy(true);
    try {
      await autosaver.flush(pageId);
      await restorePageVersion(selected);
      onRestored();
      onClose();
    } catch (error) {
      onError(error);
      setBusy(false);
    }
  };

  const changes = lines ? countChanges(lines) : null;

  return (
    <div className="modal-backdrop centered" onMouseDown={onClose}>
      <div
        className="history-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("historyTitle")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="settings-header">
          <div className="trash-title">
            <span className="icon-tile">
              <HistoryIcon />
            </span>
            <div>
              <h2>{t("historyTitle")}</h2>
              <p className="settings-description">{t("historyDescription")}</p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t("dismiss")}
            title={t("dismiss")}
          >
            <CloseIcon />
          </button>
        </header>

        {versions && versions.length === 0 ? (
          <div className="history-empty">
            <span className="icon-tile">
              <HistoryIcon />
            </span>
            <div className="setting-row-title">{t("historyEmpty")}</div>
            <p className="settings-description">{t("historyEmptyHint")}</p>
          </div>
        ) : (
          <div className="history-body">
            <nav className="history-list" aria-label={t("historyVersions")}>
              {entries.map((entry, index) => {
                const date = new Date(entry.savedAt);
                const day = dayLabel(date);
                const newDay = index === 0 || dayLabel(new Date(entries[index - 1].savedAt)) !== day;
                return (
                  <Fragment key={entry.choice}>
                    {newDay && <div className="history-day">{day}</div>}
                    <button
                      type="button"
                      className={entry.choice === selected ? "history-entry selected" : "history-entry"}
                      aria-current={entry.choice === selected}
                      onClick={() => setSelected(entry.choice)}
                    >
                      <span className="history-entry-time">{formatTime(date)}</span>
                      {entry.choice === "current" && (
                        <span className="history-badge">{t("historyCurrentBadge")}</span>
                      )}
                    </button>
                  </Fragment>
                );
              })}
            </nav>

            <section className="history-compare">
              <div className="history-compare-bar">
                <label className="history-compare-label">
                  {t("historyCompareWith")}
                  <span className="select">
                    <select
                      value={String(other)}
                      onChange={(event) =>
                        setCompareWith(event.target.value === "current" ? "current" : Number(event.target.value))
                      }
                    >
                      {entries
                        .filter((entry) => entry.choice !== selected)
                        .map((entry) => (
                          <option key={entry.choice} value={String(entry.choice)}>
                            {entryLabel(entry)}
                          </option>
                        ))}
                    </select>
                    <ChevronIcon expanded />
                  </span>
                </label>
                {changes && (
                  <span className="history-stats">
                    <span className="history-stat-added">+{changes.added}</span>
                    <span className="history-stat-removed">−{changes.removed}</span>
                  </span>
                )}
              </div>
              {lines && (
                <p className="settings-description history-direction">
                  {format("historyDirection", {
                    from: entryLabel({ choice: older, savedAt: savedAtOf(older) }),
                    to: entryLabel({ choice: newer, savedAt: savedAtOf(newer) }),
                  })}
                </p>
              )}
              <div className="history-diff">
                {lines && changes && changes.added + changes.removed === 0 && (
                  <p className="settings-description">{t("historyNoChanges")}</p>
                )}
                {lines && (
                  <DiffView
                    lines={lines}
                    unfolded={unfolded}
                    onUnfold={(start) => setUnfolded((previous) => new Set(previous).add(start))}
                  />
                )}
              </div>
            </section>
          </div>
        )}

        {versions && versions.length > 0 && (
          <footer className="trash-footer">
            <span className="settings-description">{t("historyRestoreHint")}</span>
            <button
              type="button"
              className="button primary"
              disabled={busy || selected === "current"}
              onClick={() => void handleRestore()}
            >
              <RestoreIcon />
              {t("historyRestore")}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}

/** The lines of a comparison, with long runs of unchanged lines folded. */
function DiffView({
  lines,
  unfolded,
  onUnfold,
}: {
  lines: DiffLine[];
  unfolded: Set<number>;
  onUnfold: (start: number) => void;
}) {
  // Lines near a change stay visible; the others fold in runs.
  const near = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === "same") return;
    const from = Math.max(0, index - CONTEXT_LINES);
    const to = Math.min(lines.length - 1, index + CONTEXT_LINES);
    for (let i = from; i <= to; i++) near[i] = true;
  });

  const rows: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    if (near[index] || lines[index].kind !== "same") {
      rows.push(<DiffRow key={index} line={lines[index]} />);
      index++;
      continue;
    }
    const start = index;
    while (index < lines.length && !near[index]) index++;
    const count = index - start;
    if (count <= 2 || unfolded.has(start)) {
      for (let i = start; i < index; i++) rows.push(<DiffRow key={i} line={lines[i]} />);
    } else {
      rows.push(
        <button key={`fold-${start}`} type="button" className="diff-fold" onClick={() => onUnfold(start)}>
          {format("historyUnchanged", { count: String(count) })}
        </button>,
      );
    }
  }
  return <div className="diff">{rows}</div>;
}

function DiffRow({ line }: { line: DiffLine }) {
  const sign = line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " ";
  // A line that changed as a whole needs no word marks: its color says it.
  const whole = line.parts.length === 1;
  return (
    <div className={`diff-line ${line.kind}`}>
      <span className="diff-sign" aria-hidden="true">
        {sign}
      </span>
      <span className="diff-text">
        {line.parts.map((part, i) =>
          part.kind === "same" || whole ? (
            <Fragment key={i}>{part.text}</Fragment>
          ) : part.kind === "added" ? (
            <ins key={i}>{part.text}</ins>
          ) : (
            <del key={i}>{part.text}</del>
          ),
        )}
      </span>
    </div>
  );
}
