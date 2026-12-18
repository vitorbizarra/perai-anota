import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { format, t, type MessageKey } from "../i18n";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CloseIcon } from "../sidebar/icons";

/** One stop of the tour: what it points at (if anything) and what it says. */
export interface TourStep {
  /** `data-tour` value of the element to highlight; none for a centered card. */
  target?: string;
  title: MessageKey;
  body: MessageKey;
  /** Values for `{name}` placeholders in the body. */
  values?: Record<string, string>;
  /** Extra lines, shown as a list of tips under the text. */
  tips?: MessageKey[];
  icon?: ReactNode;
}

interface TourProps {
  steps: TourStep[];
  /** Called when the tour is finished or skipped. */
  onClose: () => void;
  /**
   * Called as each step shows, to bring its element into view (a narrow
   * screen opens its drawer for the sidebar's steps). The element is looked
   * for once the screen has redrawn.
   */
  onStepChange?: (step: TourStep) => void;
}

const CARD_WIDTH = 340;
const GAP = 14;
const MARGIN = 12;
/** Room around the highlighted element. */
const PAD = 6;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** The visible element a step points at, or null when it is not on screen. */
function findTarget(step: TourStep): HTMLElement | null {
  if (!step.target) return null;
  const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? element : null;
}

/** Where the card goes: right of the element if it fits, else below or above, kept on screen. */
function cardPosition(box: Box | null, cardHeight: number): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!box) return { top: Math.max(MARGIN, (vh - cardHeight) / 2), left: (vw - CARD_WIDTH) / 2 };
  const clampTop = (top: number) => Math.min(Math.max(MARGIN, top), vh - cardHeight - MARGIN);
  const clampLeft = (left: number) => Math.min(Math.max(MARGIN, left), vw - CARD_WIDTH - MARGIN);
  if (box.left + box.width + GAP + CARD_WIDTH + MARGIN <= vw) {
    return { top: clampTop(box.top), left: box.left + box.width + GAP };
  }
  if (box.top + box.height + GAP + cardHeight + MARGIN <= vh) {
    return { top: box.top + box.height + GAP, left: clampLeft(box.left) };
  }
  return { top: clampTop(box.top - GAP - cardHeight), left: clampLeft(box.left) };
}

/**
 * A guided tour over the app: a spotlight on one part of the screen at a time
 * and a card explaining it. Steps whose element is not on screen (a collapsed
 * sidebar, a hidden section) are shown as a centered card instead.
 */
export function Tour({ steps, onClose, onStepChange }: TourProps) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardHeight, setCardHeight] = useState(220);
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const measure = useCallback(() => {
    const element = findTarget(step);
    if (!element) {
      setBox(null);
      return;
    }
    element.scrollIntoView({ block: "nearest" });
    const rect = element.getBoundingClientRect();
    setBox({ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 });
  }, [step]);

  useLayoutEffect(measure, [measure]);

  useEffect(() => {
    if (!onStepChange) return;
    onStepChange(step);
    const frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [measure, onStepChange, step]);

  useLayoutEffect(() => {
    if (cardRef.current) setCardHeight(cardRef.current.offsetHeight);
  }, [index, box]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const next = useCallback(() => (last ? onClose() : setIndex((i) => i + 1)), [last, onClose]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight" || event.key === "Enter") next();
      else if (event.key === "ArrowLeft") back();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    // Capture, so the app's own shortcuts do not run while the tour is open.
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [next, back, onClose]);

  // Move focus into the card so screen readers announce each step.
  useEffect(() => cardRef.current?.focus(), [index]);

  return (
    <div className="tour" role="presentation">
      {box ? (
        <div
          className="tour-spotlight"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
        />
      ) : (
        <div className="tour-backdrop" />
      )}
      <div
        ref={cardRef}
        className={box ? "tour-card" : "tour-card centered"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        style={{ width: CARD_WIDTH, ...cardPosition(box, cardHeight) }}
      >
        <div className="tour-card-header">
          {step.icon && <span className="icon-tile">{step.icon}</span>}
          <span className="tour-progress">
            {format("tourProgress", { current: String(index + 1), total: String(steps.length) })}
          </span>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t("tourSkip")}
            title={t("tourSkip")}
          >
            <CloseIcon />
          </button>
        </div>
        <h2 id="tour-title" className="tour-title">
          {t(step.title)}
        </h2>
        <p id="tour-body" className="tour-body">
          {step.values ? format(step.body, step.values) : t(step.body)}
        </p>
        {step.tips && (
          <ul className="tour-tips">
            {step.tips.map((tip) => (
              <li key={tip}>{t(tip)}</li>
            ))}
          </ul>
        )}
        <div className="tour-dots" aria-hidden="true">
          {steps.map((_, i) => (
            <span key={i} className={i === index ? "active" : undefined} />
          ))}
        </div>
        <div className="tour-actions">
          {index === 0 ? (
            <button type="button" className="button" onClick={onClose}>
              <CloseIcon />
              {t("tourSkip")}
            </button>
          ) : (
            <button type="button" className="button" onClick={back}>
              <ArrowLeftIcon />
              {t("tourBack")}
            </button>
          )}
          <button type="button" className="button primary" onClick={next}>
            {last ? <CheckIcon /> : <ArrowRightIcon />}
            {last ? t("tourDone") : index === 0 ? t("tourStart") : t("tourNext")}
          </button>
        </div>
      </div>
    </div>
  );
}
