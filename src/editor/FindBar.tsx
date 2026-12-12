import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BlockNoteEditor } from "@blocknote/core";

import { format, t } from "../i18n";
import { ArrowDownIcon, ArrowUpIcon, ChevronIcon, CloseIcon } from "../sidebar/icons";
import {
  clearMatches,
  findMatches,
  matchAtOrAfter,
  replaceAll,
  replaceMatch,
  showMatches,
  type Match,
} from "./findInPage";

export interface FindRequest {
  /** Text to search for, such as the words selected when the bar opened. */
  query: string;
  replace: boolean;
  /** Changes on every Ctrl+F, so the bar takes the focus again when already open. */
  id: number;
}

interface FindBarProps {
  // Any schema: the bar only reads the ProseMirror document.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editor: BlockNoteEditor<any, any, any>;
  request: FindRequest;
  /** Changes with every edit, so the matches follow the document. */
  revision: number;
  readOnly: boolean;
  onClose: () => void;
}

/** What was last searched for, offered again when the bar reopens. */
let lastQuery = "";

/** Find, and replace, in the open page: the bar at its top right. */
export function FindBar({ editor, request, revision, readOnly, onClose }: FindBarProps) {
  const [query, setQuery] = useState(request.query || lastQuery);
  const [replacement, setReplacement] = useState("");
  const [replaceOpen, setReplaceOpen] = useState(request.replace && !readOnly);
  const [matches, setMatches] = useState<Match[]>([]);
  const [current, setCurrent] = useState(0);
  const findRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  /** Scroll to the current match only when the user moved to it. */
  const scrollRef = useRef(true);

  // A new Ctrl+F or Ctrl+H: take its text and the focus.
  useEffect(() => {
    if (request.query) setQuery(request.query);
    if (request.replace && !readOnly) setReplaceOpen(true);
    const input = request.replace && !readOnly ? replaceRef.current : findRef.current;
    input?.focus();
    input?.select();
    scrollRef.current = true;
  }, [request, readOnly]);

  // Look again when the query or the document changes.
  useLayoutEffect(() => {
    lastQuery = query;
    const found = findMatches(editor.prosemirrorView.state.doc, query);
    setMatches(found);
    setCurrent((index) =>
      scrollRef.current
        ? matchAtOrAfter(found, editor.prosemirrorView.state.selection.from)
        : Math.min(index, Math.max(found.length - 1, 0)),
    );
  }, [editor, query, revision]);

  useLayoutEffect(() => {
    showMatches(editor.prosemirrorView, matches, current, scrollRef.current);
    scrollRef.current = false;
  }, [editor, matches, current]);

  useEffect(() => clearMatches, []);

  const go = (step: number) => {
    if (matches.length === 0) return;
    scrollRef.current = true;
    setCurrent((index) => (index + step + matches.length) % matches.length);
  };

  const close = () => {
    const match = matches[current];
    onClose();
    // Leave the match selected, as the browser's find does.
    if (match) editor._tiptapEditor.commands.setTextSelection(match);
    editor.focus();
  };

  const replaceCurrent = () => {
    const match = matches[current];
    if (!match) return;
    scrollRef.current = true;
    replaceMatch(editor.prosemirrorView, match, replacement);
  };

  const replaceEvery = () => {
    if (matches.length === 0) return;
    replaceAll(editor.prosemirrorView, matches, replacement);
  };

  const handleFindKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      go(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  const handleReplaceKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) replaceEvery();
      else replaceCurrent();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  const count =
    matches.length === 0
      ? query
        ? t("findNoResults")
        : ""
      : format("findCount", { current: String(current + 1), total: String(matches.length) });

  return (
    <div className="find-bar-anchor">
      <div className="find-bar" role="search" aria-label={t("findInPage")}>
        <div className="find-row">
          {!readOnly && (
            <button
              type="button"
              className="toolbar-button find-toggle"
              onClick={() => setReplaceOpen((open) => !open)}
              aria-expanded={replaceOpen}
              aria-label={t("findToggleReplace")}
              title={`${t("findToggleReplace")} (Ctrl+H)`}
            >
              <ChevronIcon expanded={replaceOpen} />
            </button>
          )}
          <input
            ref={findRef}
            className="input find-input"
            value={query}
            placeholder={t("findPlaceholder")}
            aria-label={t("findPlaceholder")}
            onChange={(event) => {
              scrollRef.current = true;
              setQuery(event.target.value);
            }}
            onKeyDown={handleFindKeyDown}
          />
          <span className={matches.length === 0 && query ? "find-count empty" : "find-count"} aria-live="polite">
            {count}
          </span>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => go(-1)}
            disabled={matches.length === 0}
            aria-label={t("findPrevious")}
            title={`${t("findPrevious")} (Shift+Enter)`}
          >
            <ArrowUpIcon />
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => go(1)}
            disabled={matches.length === 0}
            aria-label={t("findNext")}
            title={`${t("findNext")} (Enter)`}
          >
            <ArrowDownIcon />
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={close}
            aria-label={t("findClose")}
            title={`${t("findClose")} (Esc)`}
          >
            <CloseIcon />
          </button>
        </div>
        {replaceOpen && !readOnly && (
          <div className="find-row find-replace-row">
            <input
              ref={replaceRef}
              className="input find-input"
              value={replacement}
              placeholder={t("replacePlaceholder")}
              aria-label={t("replacePlaceholder")}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={handleReplaceKeyDown}
            />
            <button
              type="button"
              className="button find-button"
              onClick={replaceCurrent}
              disabled={matches.length === 0}
              title={`${t("replaceOne")} (Enter)`}
            >
              {t("replaceOne")}
            </button>
            <button
              type="button"
              className="button find-button"
              onClick={replaceEvery}
              disabled={matches.length === 0}
              title={`${t("replaceAll")} (Ctrl+Enter)`}
            >
              {t("replaceAll")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
