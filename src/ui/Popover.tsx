import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const VIEWPORT_MARGIN = 8;
const GAP = 4;

interface PopoverProps {
  /** What it opens from: it shows under it, or above when there is no room. */
  anchor: RefObject<HTMLElement | null>;
  label: string;
  className?: string;
  children: ReactNode;
  onClose: () => void;
}

/**
 * A small panel over everything, dialogs included, so nothing clips it. It
 * closes on Escape (leaving the dialog under it open), when something else is
 * clicked or focused, and when what is behind it scrolls.
 */
export function Popover({ anchor, label, className, children, onClose }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  // On every render: a month with more weeks makes it taller.
  useLayoutEffect(() => {
    if (!ref.current || !anchor.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    const box = anchor.current.getBoundingClientRect();
    const below = box.bottom + GAP;
    const fits = below + height + VIEWPORT_MARGIN <= window.innerHeight;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(box.left, window.innerWidth - width - VIEWPORT_MARGIN));
    const top = Math.max(VIEWPORT_MARGIN, fits ? below : box.top - GAP - height);
    setPosition((current) => (current.left === left && current.top === top ? current : { left, top }));
  });

  useEffect(() => {
    const outside = (target: EventTarget | null) =>
      target instanceof Node && !ref.current?.contains(target) && !anchor.current?.contains(target);
    const handlePointerDown = (event: MouseEvent) => {
      if (outside(event.target)) onClose();
    };
    const handleFocus = (event: FocusEvent) => {
      if (outside(event.target)) onClose();
    };
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("mousedown", handlePointerDown, true);
    window.addEventListener("focusin", handleFocus);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown, true);
      window.removeEventListener("focusin", handleFocus);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      className={`menu popover${className ? ` ${className}` : ""}`}
      role="dialog"
      aria-label={label}
      data-popover=""
      style={position}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Whether a popover is open: Escape closes it before the dialog under it. */
export function popoverOpen(): boolean {
  return document.querySelector("[data-popover]") !== null;
}
