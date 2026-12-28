import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import type { Label } from "../api/labels";
import {
  MATCH_END,
  MATCH_START,
  searchPages,
  type PageSummary,
  type SearchResult,
} from "../api/pages";
import { labelStyle } from "../editor/PageLabels";
import { t } from "../i18n";
import { SearchIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import { Highlighted } from "./Highlighted";

const SEARCH_DEBOUNCE_MS = 150;

/** A snippet taken from the title alone would only repeat it, so hide it. */
function snippetRepeatsTitle(result: SearchResult): boolean {
  const plain = result.snippet.split(MATCH_START).join("").split(MATCH_END).join("");
  return plain === result.title;
}

/** Something the app does, found by its name like a page. */
export interface SearchCommand {
  label: string;
  /** Other words that find it. */
  keywords: string;
  icon: ReactNode;
  onSelect: () => void;
}

function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Every word typed has to start one of the command's words. */
function matches(command: SearchCommand, query: string): boolean {
  const typed = words(query);
  if (typed.join("").length < 2) return false;
  const known = words(`${command.label} ${command.keywords}`);
  return typed.every((word) => known.some((other) => other.startsWith(word)));
}

interface SearchDialogProps {
  workspaceId: number;
  /** The workspace's pages, to show their labels and list them by label. */
  pages: readonly PageSummary[];
  /** The workspace's labels, offered as filters under the search field. */
  labels: readonly Label[];
  /** Offered after the pages when what is typed matches them. */
  commands: readonly SearchCommand[];
  onSelect: (id: number) => void;
  onClose: () => void;
  onError: (error: unknown) => void;
}

export function SearchDialog(props: SearchDialogProps) {
  const { workspaceId, pages, labels, commands, onSelect, onClose, onError } = props;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searched, setSearched] = useState(false);
  /** Ids of the labels chosen as filters: pages with any of them. */
  const [labelFilter, setLabelFilter] = useState<number[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const labelsById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);

  const toggleLabel = (id: number) => {
    setLabelFilter((current) =>
      current.includes(id) ? current.filter((other) => other !== id) : [...current, id],
    );
    setActiveIndex(0);
  };

  // Debounced search; responses for outdated queries are ignored. With labels
  // chosen and nothing typed, every page with them is listed.
  useEffect(() => {
    if (!query.trim()) {
      setSearched(labelFilter.length > 0);
      setResults(
        pages
          .filter((page) => page.labels.some((id) => labelFilter.includes(id)))
          .map((page) => ({ id: page.id, title: page.title, icon: page.icon, snippet: page.title })),
      );
      setActiveIndex(0);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      searchPages(workspaceId, query, labelFilter)
        .then((found) => {
          if (cancelled) return;
          setResults(found);
          setActiveIndex(0);
          setSearched(true);
        })
        .catch((error: unknown) => {
          if (!cancelled) onError(error);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, workspaceId, labelFilter, pages, onError]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const foundCommands = commands.filter((command) => matches(command, query));
  const count = results.length + foundCommands.length;

  const choose = (index: number) => {
    if (index < results.length) onSelect(results[index].id);
    else if (index < count) foundCommands[index - results.length].onSelect();
    else return;
    onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((i) => Math.min(i + 1, Math.max(count - 1, 0)));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((i) => Math.max(i - 1, 0));
        break;
      case "Enter":
        event.preventDefault();
        choose(activeIndex);
        break;
      case "Escape":
        event.preventDefault();
        onClose();
        break;
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("searchTitle")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="search-header">
          <SearchIcon />
          <input
            className="search-input"
            value={query}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        {labels.length > 0 && (
          <div className="search-labels" role="group" aria-label={t("filterByLabel")}>
            {labels.map((label) => {
              const on = labelFilter.includes(label.id);
              return (
                <button
                  key={label.id}
                  type="button"
                  className={on ? "search-label on" : "search-label"}
                  style={labelStyle(label.color)}
                  aria-pressed={on}
                  onClick={() => toggleLabel(label.id)}
                >
                  <span className="label-dot" style={labelStyle(label.color)} />
                  {label.name}
                </button>
              );
            })}
          </div>
        )}
        {count > 0 ? (
          <ul className="search-results" role="listbox" ref={listRef}>
            {results.map((result, index) => (
              <li
                key={result.id}
                data-index={index}
                role="option"
                aria-selected={index === activeIndex}
                className={index === activeIndex ? "search-result active" : "search-result"}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                <span className="icon-tile">
                  <PageGlyph icon={result.icon} />
                </span>
                <div className="search-result-text">
                  <div className="search-result-title">
                    <span>{result.title || t("untitledPage")}</span>
                    {(pagesById.get(result.id)?.labels ?? []).map((id) => {
                      const label = labelsById.get(id);
                      return (
                        label && (
                          <span key={id} className="label-badge" style={labelStyle(label.color)}>
                            <span className="label-badge-name">{label.name}</span>
                          </span>
                        )
                      );
                    })}
                  </div>
                  {!snippetRepeatsTitle(result) && (
                    <div className="search-result-snippet">
                      <Highlighted text={result.snippet} />
                    </div>
                  )}
                </div>
              </li>
            ))}
            {foundCommands.map((command, i) => {
              const index = results.length + i;
              return (
                <li
                  key={command.label}
                  data-index={index}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={index === activeIndex ? "search-result active" : "search-result"}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => choose(index)}
                >
                  <span className="icon-tile">{command.icon}</span>
                  <div className="search-result-text">
                    <div className="search-result-title">
                      <span>{command.label}</span>
                    </div>
                    <div className="search-result-snippet">{t("searchCommand")}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="search-empty">
            <span className="icon-tile">
              <SearchIcon />
            </span>
            <div className="setting-row-title">
              {searched
                ? t(query.trim() ? "searchNoResults" : "searchNoLabeledPages")
                : t("searchTitle")}
            </div>
            <p className="settings-description">
              {searched
                ? t(query.trim() ? "searchNoResultsHint" : "searchNoLabeledPagesHint")
                : t(labels.length > 0 ? "searchHintWithLabels" : "searchHint")}
            </p>
          </div>
        )}
        <footer className="search-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t("searchNavigate")}
          </span>
          <span>
            <kbd>Enter</kbd> {t("searchOpen")}
          </span>
          <span>
            <kbd>Esc</kbd> {t("searchClose")}
          </span>
        </footer>
      </div>
    </div>
  );
}
