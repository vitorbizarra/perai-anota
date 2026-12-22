import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";

import { t } from "../i18n";
import { CloseIcon, CodeIcon, PlusIcon, SigmaIcon, TableIcon, TrashIcon } from "../sidebar/icons";
import { codeLanguages, createLanguagePicker } from "./codeBlockLanguage";
import { renderLatex } from "./math";
import { codeLanguage } from "./normalizeContent";
import {
  isEmptyPart,
  parseQuizContent,
  quizContentToMarkdown,
  type QuizElement,
  type QuizPart,
  type TableAlign,
} from "./quizMarkup";

/**
 * The field for a quiz's question or explanation: text, with tables, code and
 * formulas in between, each edited in its own way. A text field always comes
 * first and after each element, so there is somewhere to write around them.
 */

type Keyed<T> = T & { key: number };

let nextKey = 0;
const keyed = <T extends QuizPart>(part: T): Keyed<T> => ({ ...part, key: nextKey++ });

/** The parts with a text field first and after each element. */
function withTextFields(parts: readonly Keyed<QuizPart>[]): Keyed<QuizPart>[] {
  const out: Keyed<QuizPart>[] = [];
  for (const part of parts) {
    const previous = out[out.length - 1];
    if (part.type === "text" && previous?.type === "text") {
      const text = [previous.text, part.text].filter((piece) => piece.trim() !== "").join("\n");
      out[out.length - 1] = { ...previous, text };
      continue;
    }
    if (part.type !== "text" && previous?.type !== "text") out.push(keyed({ type: "text", text: "" }));
    out.push(part);
  }
  if (out[out.length - 1]?.type !== "text") out.push(keyed({ type: "text", text: "" }));
  return out;
}

const read = (markdown: string) => withTextFields(parseQuizContent(markdown).map(keyed));

interface QuizContentEditorProps {
  value: string;
  placeholder: string;
  label: string;
  /** Rows of the text field while there is nothing else. */
  rows: number;
  autoFocus?: boolean;
  onChange: (markdown: string) => void;
}

export function QuizContentEditor({ value, placeholder, label, rows, autoFocus, onChange }: QuizContentEditorProps) {
  const [parts, setParts] = useState(() => read(value));
  const sent = useRef(value);
  const rootRef = useRef<HTMLDivElement>(null);
  /** The text field last written in and its cursor, where an element is inserted. */
  const caret = useRef<{ key: number; at: number } | null>(null);
  /** The element just inserted, to focus once drawn. */
  const [focusKey, setFocusKey] = useState<number | null>(null);

  // Changed from outside, such as by undo.
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setParts(read(value));
  }, [value]);

  useEffect(() => {
    if (autoFocus) rootRef.current?.querySelector("textarea")?.focus();
    // Only when the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (focusKey === null) return;
    rootRef.current?.querySelector<HTMLElement>(`[data-part="${focusKey}"] :is(textarea, input)`)?.focus();
    setFocusKey(null);
  }, [focusKey]);

  const change = (next: Keyed<QuizPart>[]) => {
    setParts(next);
    const markdown = quizContentToMarkdown(next);
    if (markdown === sent.current) return;
    sent.current = markdown;
    onChange(markdown);
  };

  const replace = (part: Keyed<QuizPart>) => change(parts.map((other) => (other.key === part.key ? part : other)));

  const remove = (key: number) => {
    const index = parts.findIndex((part) => part.key === key);
    const next = withTextFields(parts.filter((part) => part.key !== key));
    change(next);
    const before = parts[index - 1];
    if (before) setFocusKey(before.key);
  };

  const insert = (element: QuizElement) => {
    const part = keyed(element);
    const found = parts.findIndex((other) => other.key === caret.current?.key);
    const index = found >= 0 ? found : parts.length - 1;
    const target = parts[index];
    if (target.type !== "text") return;
    // The text is split where the cursor was.
    const at = found >= 0 ? caret.current!.at : target.text.length;
    const before = { ...target, text: target.text.slice(0, at).trimEnd() };
    const after = keyed({ type: "text", text: target.text.slice(at).trimStart() });
    change(withTextFields([...parts.slice(0, index), before, part, after, ...parts.slice(index + 1)]));
    setFocusKey(part.key);
  };

  return (
    <div className="quiz-content-editor" ref={rootRef} role="group" aria-label={label}>
      {parts.map((part, index) => {
        if (part.type === "text") {
          const only = parts.length === 1;
          const remember = (field: HTMLTextAreaElement) => {
            caret.current = { key: part.key, at: field.selectionStart };
          };
          return (
            <div key={part.key} data-part={part.key}>
              <textarea
                className="quiz-input"
                rows={only ? rows : 1}
                value={part.text}
                aria-label={label}
                placeholder={index === 0 ? placeholder : t("quizContinueText")}
                onChange={(event) => {
                  remember(event.target);
                  replace({ ...part, text: event.target.value });
                }}
                onSelect={(event) => remember(event.currentTarget)}
                onFocus={(event) => remember(event.currentTarget)}
              />
            </div>
          );
        }
        const onRemove = () => remove(part.key);
        return (
          <div key={part.key} data-part={part.key}>
            {part.type === "code" && <CodePart part={part} onChange={replace} onRemove={onRemove} />}
            {part.type === "math" && <MathPart part={part} onChange={replace} onRemove={onRemove} />}
            {part.type === "table" && <TablePart part={part} onChange={replace} onRemove={onRemove} />}
          </div>
        );
      })}
      {/* The buttons keep the focus, and so the cursor, in the text. */}
      <div className="quiz-insert" onMouseDown={(event) => event.preventDefault()}>
        <button
          type="button"
          className="button small"
          onClick={() =>
            insert({ type: "table", rows: [["", ""], ["", ""], ["", ""]], align: [null, null] })
          }
        >
          <TableIcon />
          {t("quizInsertTable")}
        </button>
        <button
          type="button"
          className="button small"
          onClick={() => insert({ type: "code", language: lastLanguage, code: "" })}
        >
          <CodeIcon />
          {t("quizInsertCode")}
        </button>
        <button type="button" className="button small" onClick={() => insert({ type: "math", latex: "" })}>
          <SigmaIcon />
          {t("quizInsertMath")}
        </button>
      </div>
    </div>
  );
}

/** The language of the last code written, for the next one. */
let lastLanguage = "text";

interface PartProps<T extends QuizElement> {
  part: Keyed<T>;
  onChange: (part: Keyed<QuizPart>) => void;
  onRemove: () => void;
}

/** The frame of an element: what it is, its controls and a button to remove it. */
function PartFrame(props: { icon: ReactNode; title: ReactNode; onRemove: () => void; children: ReactNode }) {
  return (
    <div className="quiz-part">
      <div className="quiz-part-header">
        {props.icon}
        <span className="quiz-part-title">{props.title}</span>
        <button
          type="button"
          className="icon-button"
          title={t("quizRemoveElement")}
          aria-label={t("quizRemoveElement")}
          onClick={props.onRemove}
        >
          <TrashIcon />
        </button>
      </div>
      {props.children}
    </div>
  );
}

/** Backspace in an element with nothing in it removes it. */
function removesEmpty(event: KeyboardEvent, part: QuizElement): boolean {
  return event.key === "Backspace" && !event.repeat && isEmptyPart(part);
}

function CodePart({ part, onChange, onRemove }: PartProps<Extract<QuizPart, { type: "code" }>>) {
  const pickerRef = useRef<HTMLSpanElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const pick = useRef<(language: string) => void>(() => {});
  pick.current = (language) => {
    lastLanguage = language;
    onChange({ ...part, language });
  };
  const language = codeLanguage(part.language);

  useEffect(() => {
    const picker = createLanguagePicker({
      languages: codeLanguages,
      current: language,
      editable: true,
      onPick: (id) => pick.current(id),
      onDone: () => fieldRef.current?.focus(),
    });
    pickerRef.current?.replaceChildren(picker.dom);
    return () => picker.destroy();
  }, [language]);

  return (
    <PartFrame icon={<CodeIcon />} title={<span ref={pickerRef} />} onRemove={onRemove}>
      <textarea
        ref={fieldRef}
        className="quiz-input quiz-code-input"
        rows={3}
        value={part.code}
        spellCheck={false}
        wrap="off"
        placeholder={t("quizCodePlaceholder")}
        onChange={(event) => onChange({ ...part, code: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Tab" && !event.shiftKey) {
            event.preventDefault();
            const field = event.currentTarget;
            field.setRangeText("  ", field.selectionStart, field.selectionEnd, "end");
            onChange({ ...part, code: field.value });
          } else if (removesEmpty(event, part) && part.code === "") {
            event.preventDefault();
            onRemove();
          }
        }}
      />
    </PartFrame>
  );
}

function MathPart({ part, onChange, onRemove }: PartProps<Extract<QuizPart, { type: "math" }>>) {
  const preview = useMemo(() => renderLatex(part.latex, true), [part.latex]);
  return (
    <PartFrame icon={<SigmaIcon />} title={t("quizInsertMath")} onRemove={onRemove}>
      <textarea
        className="quiz-input quiz-code-input"
        rows={1}
        value={part.latex}
        spellCheck={false}
        placeholder="\int_0^1 x^2\,dx = \frac{1}{3}"
        onChange={(event) => onChange({ ...part, latex: event.target.value })}
        onKeyDown={(event) => {
          if (!removesEmpty(event, part)) return;
          event.preventDefault();
          onRemove();
        }}
      />
      {part.latex.trim() !== "" && (
        <div className="quiz-math quiz-math-preview" dangerouslySetInnerHTML={{ __html: preview }} />
      )}
    </PartFrame>
  );
}

function TablePart({ part, onChange, onRemove }: PartProps<Extract<QuizPart, { type: "table" }>>) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [focusCell, setFocusCell] = useState<[number, number] | null>(null);
  const { rows, align } = part;
  const columns = rows[0].length;

  const cellAt = (row: number, column: number) =>
    tableRef.current?.querySelector<HTMLInputElement>(`[data-cell="${row}-${column}"]`);

  useEffect(() => {
    if (!focusCell) return;
    cellAt(...focusCell)?.focus();
    setFocusCell(null);
  }, [focusCell]);

  const update = (next: string[][], nextAlign: TableAlign[] = align) =>
    onChange({ ...part, rows: next, align: nextAlign });

  const setCell = (row: number, column: number, text: string) =>
    update(rows.map((cells, r) => (r === row ? cells.map((cell, c) => (c === column ? text : cell)) : cells)));

  const addRow = (at: number, column = 0) => {
    update([...rows.slice(0, at), Array<string>(columns).fill(""), ...rows.slice(at)]);
    setFocusCell([at, column]);
  };
  const addColumn = () => {
    update(rows.map((cells) => [...cells, ""]), [...align, null]);
    setFocusCell([0, columns]);
  };
  const removeRow = (row: number) => update(rows.filter((_, r) => r !== row));
  const removeColumn = (column: number) =>
    update(rows.map((cells) => cells.filter((_, c) => c !== column)), align.filter((_, c) => c !== column));

  // Cells copied from a spreadsheet or a web page fill the table from this one on.
  const paste = (event: ClipboardEvent, row: number, column: number) => {
    const text = event.clipboardData.getData("text/plain").replace(/\r?\n$/, "");
    if (!text.includes("\t")) return;
    event.preventDefault();
    const pasted = text.split(/\r?\n/).map((line) => line.split("\t"));
    const width = Math.max(columns, column + Math.max(...pasted.map((cells) => cells.length)));
    const height = Math.max(rows.length, row + pasted.length);
    update(
      Array.from({ length: height }, (_, r) =>
        Array.from({ length: width }, (_, c) => pasted[r - row]?.[c - column]?.trim() ?? rows[r]?.[c] ?? ""),
      ),
      Array.from({ length: width }, (_, c) => align[c] ?? null),
    );
  };

  const handleKeyDown = (event: KeyboardEvent, row: number, column: number) => {
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (row === rows.length - 1) addRow(rows.length, column);
      else cellAt(row + 1, column)?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = cellAt(row + (event.key === "ArrowDown" ? 1 : -1), column);
      if (!next) return;
      event.preventDefault();
      next.focus();
    }
  };

  return (
    <PartFrame icon={<TableIcon />} title={t("quizInsertTable")} onRemove={onRemove}>
      <div className="quiz-table-scroll">
        <table className="quiz-table quiz-table-edit" ref={tableRef}>
          <tbody>
            {rows.map((cells, row) => (
              <tr key={row}>
                {cells.map((cell, column) => {
                  const Cell = row === 0 ? "th" : "td";
                  return (
                    <Cell key={column}>
                      <input
                        data-cell={`${row}-${column}`}
                        value={cell}
                        placeholder={row === 0 ? t("quizTableHeader") : undefined}
                        aria-label={`${row + 1}, ${column + 1}`}
                        style={{ textAlign: align[column] ?? undefined }}
                        onChange={(event) => setCell(row, column, event.target.value)}
                        onKeyDown={(event) => handleKeyDown(event, row, column)}
                        onPaste={(event) => paste(event, row, column)}
                      />
                      {row === 0 && columns > 1 && (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="quiz-table-remove is-column"
                          title={t("quizRemoveColumn")}
                          aria-label={t("quizRemoveColumn")}
                          onClick={() => removeColumn(column)}
                        >
                          <CloseIcon />
                        </button>
                      )}
                      {row > 0 && column === columns - 1 && rows.length > 2 && (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="quiz-table-remove"
                          title={t("quizRemoveRow")}
                          aria-label={t("quizRemoveRow")}
                          onClick={() => removeRow(row)}
                        >
                          <CloseIcon />
                        </button>
                      )}
                    </Cell>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="quiz-insert">
        <button type="button" className="button small" onClick={() => addRow(rows.length)}>
          <PlusIcon />
          {t("quizAddRow")}
        </button>
        <button type="button" className="button small" onClick={addColumn}>
          <PlusIcon />
          {t("quizAddColumn")}
        </button>
      </div>
    </PartFrame>
  );
}
