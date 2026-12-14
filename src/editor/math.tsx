import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createReactBlockSpec, createReactInlineContentSpec } from "@blocknote/react";
import katex from "katex";
import "katex/dist/katex.min.css";

import { t } from "../i18n";

/**
 * Formulas written in LaTeX and drawn with KaTeX: a `math` block for a formula
 * on its own line (`$$...$$` in Markdown) and `inlineMath` content for one
 * inside a sentence (`$...$`). Both keep only the LaTeX, in `latex`. Clicking
 * one opens a small editor below it, in <body> like the app's menus, so
 * ProseMirror never sees its keys.
 */

/** KaTeX's HTML for `latex`; a mistake shows as KaTeX's red source text. */
export function renderLatex(latex: string, displayMode: boolean): string {
  return katex.renderToString(latex, {
    displayMode,
    throwOnError: false,
    // No \href, \url or \includegraphics: a formula never reaches out.
    trust: false,
    strict: "ignore",
    output: "htmlAndMathml",
  });
}

// A formula just inserted from the slash menu opens its editor right away.
// The insert sets this; the next empty formula drawn takes it.
let openNextEmpty = false;

/** Marks the formula about to be inserted to open its editor once drawn. */
export function openNextMathEditor(): void {
  openNextEmpty = true;
}

function useOpenOnInsert(latex: string, editable: boolean): boolean {
  return useMemo(() => {
    if (!editable || latex !== "" || !openNextEmpty) return false;
    openNextEmpty = false;
    return true;
    // Only on the first draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

const VIEWPORT_MARGIN = 8;

interface MathEditorProps {
  anchor: HTMLElement;
  latex: string;
  displayMode: boolean;
  onChange: (latex: string) => void;
  onClose: () => void;
}

/**
 * The LaTeX field with a live preview, under the formula. Enter (Ctrl+Enter
 * for a block formula, whose LaTeX may take several lines) or Esc closes it;
 * so does a click outside.
 */
function MathEditor({ anchor, latex, displayMode, onChange, onClose }: MathEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const preview = useMemo(() => renderLatex(latex, displayMode), [latex, displayMode]);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const box = anchor.getBoundingClientRect();
    const { width, height } = panel.getBoundingClientRect();
    let top = box.bottom + 6;
    if (top + height > window.innerHeight - VIEWPORT_MARGIN) top = box.top - height - 6;
    setPosition({
      left: Math.max(VIEWPORT_MARGIN, Math.min(box.left, window.innerWidth - width - VIEWPORT_MARGIN)),
      top: Math.max(VIEWPORT_MARGIN, top),
    });
    // Measured again as the preview grows.
  }, [anchor, preview]);

  useEffect(() => {
    const field = fieldRef.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      className="math-editor"
      style={{ left: position.left, top: position.top }}
      role="dialog"
      aria-label={t("mathEdit")}
    >
      <textarea
        ref={fieldRef}
        className="math-editor-field"
        value={latex}
        rows={displayMode ? 3 : 1}
        spellCheck={false}
        placeholder={displayMode ? "\\int_0^1 x^2\\,dx = \\frac{1}{3}" : "e^{i\\pi} + 1 = 0"}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          const done =
            event.key === "Escape" ||
            (event.key === "Enter" && (!displayMode || event.ctrlKey || event.metaKey));
          if (!done) return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      />
      {latex.trim() !== "" && (
        <div className="math-editor-preview" dangerouslySetInnerHTML={{ __html: preview }} />
      )}
      <div className="math-editor-hint">
        {displayMode ? t("mathEditHintBlock") : t("mathEditHintInline")}
      </div>
    </div>,
    document.body,
  );
}

/** The drawn formula, or a placeholder while it is empty. */
function Formula({ latex, displayMode }: { latex: string; displayMode: boolean }) {
  const html = useMemo(
    () => (latex.trim() === "" ? "" : renderLatex(latex, displayMode)),
    [latex, displayMode],
  );
  if (!html) return <span className="math-empty">{t("mathEmpty")}</span>;
  return <span className="math-rendered" dangerouslySetInnerHTML={{ __html: html }} />;
}

export const mathBlockSpec = createReactBlockSpec(
  {
    type: "math",
    propSchema: { latex: { default: "" } },
    content: "none",
  },
  {
    render: function MathBlock({ block, editor }) {
      const { latex } = block.props;
      const editable = editor.isEditable;
      const [editing, setEditing] = useState(useOpenOnInsert(latex, editable));
      const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);

      const close = () => {
        setEditing(false);
        // Back to the text, after the formula.
        const next = editor.getNextBlock(block.id);
        if (next) editor.setTextCursorPosition(next, "start");
        editor.focus();
      };

      return (
        <div
          ref={setAnchor}
          className={editing ? "math-block is-editing" : "math-block"}
          contentEditable={false}
          title={editable ? t("mathEdit") : undefined}
          onClick={(event) => {
            if (editable && event.currentTarget.contains(event.target as Node)) setEditing(true);
          }}
        >
          <Formula latex={latex} displayMode />
          {editing && anchor && (
            <MathEditor
              anchor={anchor}
              latex={latex}
              displayMode
              onChange={(value) => editor.updateBlock(block.id, { props: { latex: value } })}
              onClose={close}
            />
          )}
        </div>
      );
    },
    toExternalHTML: ({ block }) => (
      <div
        className="math-block"
        data-latex={block.props.latex}
        dangerouslySetInnerHTML={{ __html: renderLatex(block.props.latex, true) }}
      />
    ),
  },
);

export const inlineMathSpec = createReactInlineContentSpec(
  {
    type: "inlineMath",
    propSchema: { latex: { default: "" } },
    content: "none",
  },
  {
    render: function InlineMath({ inlineContent, updateInlineContent, editor }) {
      const { latex } = inlineContent.props;
      const editable = editor.isEditable;
      const [editing, setEditing] = useState(useOpenOnInsert(latex, editable));
      const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
      // `updateInlineContent` is redrawn with each change; the editor keeps the latest.
      const updateRef = useRef(updateInlineContent);
      updateRef.current = updateInlineContent;

      return (
        <span
          ref={setAnchor}
          className={editing ? "math-inline is-editing" : "math-inline"}
          title={editable ? t("mathEdit") : undefined}
          onClick={(event) => {
            if (editable && event.currentTarget.contains(event.target as Node)) setEditing(true);
          }}
        >
          <Formula latex={latex} displayMode={false} />
          {editing && anchor && (
            <MathEditor
              anchor={anchor}
              latex={latex}
              displayMode={false}
              onChange={(value) =>
                updateRef.current({ type: "inlineMath", props: { latex: value } })
              }
              onClose={() => {
                setEditing(false);
                editor.focus();
              }}
            />
          )}
        </span>
      );
    },
    toExternalHTML: ({ inlineContent }) => (
      <span
        className="math-inline"
        data-latex={inlineContent.props.latex}
        dangerouslySetInnerHTML={{ __html: renderLatex(inlineContent.props.latex, false) }}
      />
    ),
  },
);
