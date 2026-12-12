import { useEffect, useMemo, useState } from "react";
import type { BlockNoteEditor } from "@blocknote/core";

import { t } from "../i18n";
import { inlineToText } from "./plainText";

/**
 * The page's outline, floating at the right of the page as in Notion: a short
 * line for each heading, longer for bigger ones, the current one stronger. On
 * hover it opens into the list of headings; a click scrolls to the heading.
 * Shown only when the page has at least two headings.
 */

interface Heading {
  id: string;
  level: number;
  text: string;
}

interface BlockLike {
  id: string;
  type: string;
  props?: { level?: unknown };
  content?: unknown;
  children?: BlockLike[];
}

/** The page's headings in order, including those in columns and nested blocks. */
function collectHeadings(blocks: readonly BlockLike[], into: Heading[] = []): Heading[] {
  for (const block of blocks) {
    if (block.type === "heading") {
      const text = inlineToText(block.content).trim();
      if (text) into.push({ id: block.id, level: Number(block.props?.level ?? 1), text });
    }
    if (block.children) collectHeadings(block.children, into);
  }
  return into;
}

/** Where the text starts under the sticky page toolbar, from the top of the scroller. */
const TOP_OFFSET = 72;

function headingElement(id: string): HTMLElement | null {
  return document.querySelector(`.bn-editor [data-node-type="blockContainer"][data-id="${CSS.escape(id)}"]`);
}

interface PageOutlineProps {
  // Any schema: the outline only reads the document.
  editor: BlockNoteEditor<any, any, any>;
  /** Changes with every edit, so the outline follows the headings. */
  revision: number;
}

export function PageOutline({ editor, revision }: PageOutlineProps) {
  const headings = useMemo(
    () => collectHeadings(editor.document as BlockLike[]),
    // `revision` is not read: it changes with each edit, which is when to look again.
    [editor, revision],
  );
  const [current, setCurrent] = useState<string | null>(null);

  // The current heading is the last one above the top of the visible text.
  useEffect(() => {
    if (headings.length < 2) return;
    const scroller = editor.prosemirrorView.dom.closest(".content");
    if (!scroller) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = scroller.getBoundingClientRect().top + TOP_OFFSET + 8;
        let found = headings[0].id;
        for (const heading of headings) {
          const element = headingElement(heading.id);
          if (element && element.getBoundingClientRect().top <= top) found = heading.id;
        }
        setCurrent(found);
      });
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", update);
    };
  }, [editor, headings]);

  if (headings.length < 2) return null;

  // Levels counted from the page's biggest heading, so a page of H2s starts flush.
  const top = Math.min(...headings.map((h) => h.level));

  const goTo = (id: string) => {
    const element = headingElement(id);
    const scroller = element?.closest(".content");
    if (!element || !scroller) return;
    const offset = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top: scroller.scrollTop + offset - TOP_OFFSET, behavior: "smooth" });
    if (editor.isEditable) {
      editor.setTextCursorPosition(id, "end");
      // ProseMirror focuses without scrolling, so the smooth scroll goes on.
      editor.focus();
    }
  };

  return (
    <div className="page-outline-anchor">
      <nav className="page-outline" aria-label={t("tocTitle")}>
        <div className="page-outline-lines" aria-hidden="true">
          {headings.map((heading) => (
            <span
              key={heading.id}
              className={heading.id === current ? "page-outline-line current" : "page-outline-line"}
              data-depth={Math.min(heading.level - top, 2)}
            />
          ))}
        </div>
        <div className="page-outline-panel">
          <div className="page-outline-title">{t("tocTitle")}</div>
          <ol>
            {headings.map((heading) => (
              <li key={heading.id}>
                <button
                  type="button"
                  className={heading.id === current ? "page-outline-entry current" : "page-outline-entry"}
                  data-depth={Math.min(heading.level - top, 2)}
                  onClick={() => goTo(heading.id)}
                  title={heading.text}
                >
                  {heading.text}
                </button>
              </li>
            ))}
          </ol>
        </div>
      </nav>
    </div>
  );
}
