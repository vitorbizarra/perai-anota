import { useMemo, type ReactNode } from "react";
import type { PartialBlock } from "@blocknote/core";

import type { PageTemplate } from "./pageTemplates";

/** How many blocks fit in the picture. */
const MAX_ROWS = 7;
/** Line lengths, cycled so the lines look like text of different lengths. */
const WIDTHS = [78, 62, 86, 54, 70, 82, 58];

/** One block drawn as a line: a heading bar, a task, a list item, a table... */
function previewRow(block: PartialBlock, index: number): ReactNode {
  const width = `${WIDTHS[index % WIDTHS.length]}%`;
  switch (block.type) {
    case "heading":
      return <span className="tp-heading" style={{ width: `${30 + (index % 3) * 8}%` }} />;
    case "checkListItem":
      return (
        <span className="tp-item">
          <span className="tp-check" />
          <span className="tp-line" style={{ width }} />
        </span>
      );
    case "bulletListItem":
    case "numberedListItem":
      return (
        <span className="tp-item">
          <span className="tp-dot" />
          <span className="tp-line" style={{ width }} />
        </span>
      );
    case "quote":
      return (
        <span className="tp-quote">
          <span className="tp-line" style={{ width }} />
        </span>
      );
    case "divider":
      return <span className="tp-divider" />;
    case "table":
      return (
        <span className="tp-table">
          {Array.from({ length: 9 }, (_, cell) => (
            <span key={cell} className={cell < 3 ? "tp-cell tp-cell-head" : "tp-cell"} />
          ))}
        </span>
      );
    default:
      return <span className="tp-line" style={{ width }} />;
  }
}

/** A small picture of the page a template creates, in the current theme's colors. */
export function TemplatePreview({ template }: { template: PageTemplate }) {
  const blocks = useMemo(() => template.build().blocks.slice(0, MAX_ROWS), [template]);
  return (
    <span className="template-preview" aria-hidden="true">
      <span className="template-preview-page">
        <span className="tp-icon">{template.icon}</span>
        <span className="tp-title" />
        {blocks.map((block, index) => (
          <span key={index} className="tp-row">
            {previewRow(block, index)}
          </span>
        ))}
      </span>
    </span>
  );
}
