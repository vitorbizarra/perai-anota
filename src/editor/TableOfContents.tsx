import { useState } from "react";
import { createReactBlockSpec, useEditorChange } from "@blocknote/react";

import { t } from "../i18n";
import { inlineToText } from "./plainText";

/**
 * "Table of contents": a block listing the page's headings, kept up to date
 * as the page changes. A click scrolls to the heading and puts the cursor
 * there. In Markdown it is `[TOC]`, as in other editors (see `markdown.rs`).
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

function sameHeadings(a: Heading[], b: Heading[]): boolean {
  return a.length === b.length && a.every((h, i) => h.id === b[i].id && h.level === b[i].level && h.text === b[i].text);
}

export const tableOfContentsSpec = createReactBlockSpec(
  {
    type: "tableOfContents",
    propSchema: {},
    content: "none",
  },
  {
    render: ({ editor }) => {
      const read = () => collectHeadings(editor.document as BlockLike[]);
      const [headings, setHeadings] = useState(read);
      useEditorChange(() => {
        const next = read();
        setHeadings((current) => (sameHeadings(current, next) ? current : next));
      }, editor);

      // Indent by level relative to the largest heading on the page.
      const top = Math.min(...headings.map((h) => h.level), 3);

      const goTo = (id: string) => {
        document
          .querySelector(`.bn-editor [data-node-type="blockContainer"][data-id="${CSS.escape(id)}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (!editor.isEditable) return;
        editor.setTextCursorPosition(id, "end");
        editor.focus();
      };

      return (
        <nav className="toc-block" aria-label={t("tocTitle")} contentEditable={false}>
          <div className="toc-title">{t("tocTitle")}</div>
          {headings.length === 0 ? (
            <p className="toc-empty">{t("tocEmpty")}</p>
          ) : (
            <ol>
              {headings.map((heading) => (
                <li key={heading.id} style={{ paddingLeft: `${(heading.level - top) * 16}px` }}>
                  <button type="button" className="toc-entry" onClick={() => goTo(heading.id)}>
                    {heading.text}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </nav>
      );
    },
    toExternalHTML: () => <p>[TOC]</p>,
  },
);
