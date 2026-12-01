import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { MATCH_END, MATCH_START, searchPages, type SearchResult } from "../api/pages";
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

interface SearchDialogProps {
  workspaceId: number;
  onSelect: (id: number) => void;
  onClose: () => void;
  onError: (error: unknown) => void;
}

export function SearchDialog({ workspaceId, onSelect, onClose, onError }: SearchDialogProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searched, setSearched] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  // Debounced search; responses for outdated queries are ignored.
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      searchPages(workspaceId, query)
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
  }, [query, workspaceId, onError]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const choose = (result: SearchResult | undefined) => {
    if (!result) return;
    onSelect(result.id);
    onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((i) => Math.min(i + 1, results.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((i) => Math.max(i - 1, 0));
        break;
      case "Enter":
        event.preventDefault();
        choose(results[activeIndex]);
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
        {results.length > 0 ? (
          <ul className="search-results" role="listbox" ref={listRef}>
            {results.map((result, index) => (
              <li
                key={result.id}
                data-index={index}
                role="option"
                aria-selected={index === activeIndex}
                className={index === activeIndex ? "search-result active" : "search-result"}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => choose(result)}
              >
                <span className="icon-tile">
                  <PageGlyph icon={result.icon} />
                </span>
                <div className="search-result-text">
                  <div className="search-result-title">{result.title || t("untitledPage")}</div>
                  {!snippetRepeatsTitle(result) && (
                    <div className="search-result-snippet">
                      <Highlighted text={result.snippet} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="search-empty">
            <span className="icon-tile">
              <SearchIcon />
            </span>
            <div className="setting-row-title">
              {searched ? t("searchNoResults") : t("searchTitle")}
            </div>
            <p className="settings-description">
              {searched ? t("searchNoResultsHint") : t("searchHint")}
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
