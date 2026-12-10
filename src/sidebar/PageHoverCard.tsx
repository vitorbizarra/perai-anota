import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Label } from "../api/labels";
import { labelStyle } from "../editor/PageLabels";
import { PageGlyph } from "./PageGlyph";

/** How long the pointer rests on a row before its card shows. */
const SHOW_DELAY_MS = 400;
/** Room kept between the card and the window's edges. */
const EDGE_MARGIN = 8;

/**
 * Shows a card next to an element after the pointer rests on it, and hides it
 * when the pointer leaves, a button is pressed or anything scrolls.
 */
export function useHoverCard() {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const hide = useCallback(() => {
    window.clearTimeout(timerRef.current);
    setAnchor(null);
  }, []);

  const show = useCallback((element: HTMLElement) => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(
      () => setAnchor(element.getBoundingClientRect()),
      SHOW_DELAY_MS,
    );
  }, []);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // The card is fixed on screen, so it would drift off its row on a scroll.
  useEffect(() => {
    if (!anchor) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, [anchor, hide]);

  return { anchor, show, hide };
}

interface PageHoverCardProps {
  /** The row the card is shown next to. */
  anchor: DOMRect;
  title: string;
  icon: string | null;
  labels: Label[];
}

/** A page's icon, full title and label badges, beside its sidebar row. */
export function PageHoverCard({ anchor, title, icon, labels }: PageHoverCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(anchor.top);

  // Centered on the row, but kept inside the window; measured before paint.
  useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight ?? 0;
    const centered = anchor.top + anchor.height / 2 - height / 2;
    const max = window.innerHeight - height - EDGE_MARGIN;
    setTop(Math.max(EDGE_MARGIN, Math.min(centered, max)));
  }, [anchor]);

  return createPortal(
    <div
      ref={cardRef}
      className="page-hover-card"
      role="tooltip"
      style={{ top, left: anchor.right + 10 }}
    >
      <div className="page-hover-card-title">
        <PageGlyph icon={icon} />
        <span>{title}</span>
      </div>
      <div className="page-hover-card-labels">
        {labels.map((label) => (
          <span key={label.id} className="label-badge" style={labelStyle(label.color)}>
            <span className="label-badge-name">{label.name}</span>
          </span>
        ))}
      </div>
    </div>,
    document.body,
  );
}
