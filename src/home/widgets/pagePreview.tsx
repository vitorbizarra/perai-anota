import { useEffect, useState, type ReactNode } from "react";

import { getPage } from "../../api/pages";
import { inlineToText } from "../../editor/plainText";

/** Blocks shown at most: the widget only has room for the start of a page. */
const PREVIEW_BLOCKS = 40;

export interface BlockLike {
  type?: string;
  props?: { level?: unknown; checked?: unknown };
  content?: unknown;
  children?: BlockLike[];
}

/** The start of a page as plain lines: headings, paragraphs, lists and to-dos. */
export function previewLines(blocks: BlockLike[]): ReactNode[] {
  const lines: ReactNode[] = [];
  const walk = (list: BlockLike[], depth: number) => {
    let number = 0;
    for (const block of list) {
      if (lines.length >= PREVIEW_BLOCKS) return;
      number = block.type === "numberedListItem" ? number + 1 : 0;
      const text = inlineToText(block.content).trim();
      if (text) {
        const key = lines.length;
        const style = depth ? { paddingLeft: `${depth * 14}px` } : undefined;
        switch (block.type) {
          case "heading":
            lines.push(
              <p key={key} className={`pin-line pin-heading pin-h${Number(block.props?.level) || 1}`} style={style}>
                {text}
              </p>,
            );
            break;
          case "checkListItem": {
            const checked = block.props?.checked === true;
            lines.push(
              <p key={key} className={checked ? "pin-line pin-todo checked" : "pin-line pin-todo"} style={style}>
                <span className="pin-box" aria-hidden="true" />
                {text}
              </p>,
            );
            break;
          }
          case "bulletListItem":
          case "toggleListItem":
            lines.push(
              <p key={key} className="pin-line pin-item" style={style}>
                <span className="pin-marker" aria-hidden="true">•</span>
                {text}
              </p>,
            );
            break;
          case "numberedListItem":
            lines.push(
              <p key={key} className="pin-line pin-item" style={style}>
                <span className="pin-marker" aria-hidden="true">{number}.</span>
                {text}
              </p>,
            );
            break;
          case "quote":
            lines.push(
              <p key={key} className="pin-line pin-quote" style={style}>
                {text}
              </p>,
            );
            break;
          default:
            lines.push(
              <p key={key} className="pin-line" style={style}>
                {text}
              </p>,
            );
        }
      }
      if (block.children?.length) walk(block.children, depth + 1);
    }
  };
  walk(blocks, 0);
  return lines;
}

/** The blocks of a page, loaded again when the data changes elsewhere; null while loading. */
export function usePageBlocks(
  pageId: number | undefined,
  revision: number,
  onError: (err: unknown) => void,
): BlockLike[] | null {
  const [blocks, setBlocks] = useState<BlockLike[] | null>(null);

  useEffect(() => {
    if (pageId === undefined) return;
    let cancelled = false;
    getPage(pageId)
      .then((found) => {
        if (cancelled) return;
        try {
          const parsed: unknown = JSON.parse(found.content);
          setBlocks(Array.isArray(parsed) ? (parsed as BlockLike[]) : []);
        } catch {
          setBlocks([]);
        }
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [pageId, revision, onError]);

  return blocks;
}
