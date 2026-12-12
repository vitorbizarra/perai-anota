import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { fetchLinkPreview, type LinkPreview } from "../api/media";
import { t } from "../i18n";
import { GlobeIcon } from "../sidebar/icons";

/** A web address alone, as pasted: the only text that is offered a card. */
export function isWebUrl(text: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(text)) return false;
  try {
    return Boolean(new URL(text).host);
  } catch {
    return false;
  }
}

/** How long the offer waits for an answer before going away by itself. */
const OFFER_MS = 10_000;

interface LinkCardOfferProps {
  url: string;
  /** Where the pasted address ends, in window coordinates. */
  x: number;
  y: number;
  onCard: (preview: LinkPreview) => void;
  onDismiss: () => void;
}

/**
 * After a web address is pasted: a small button that turns it into a card.
 * The app goes online only when it is clicked; typing, clicking elsewhere or
 * waiting leaves the plain link.
 */
export function LinkCardOffer({ url, x, y, onCard, onDismiss }: LinkCardOfferProps) {
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (loading) return;
    const dismissOutside = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) onDismiss();
    };
    const timer = setTimeout(onDismiss, OFFER_MS);
    window.addEventListener("keydown", onDismiss, true);
    window.addEventListener("mousedown", dismissOutside, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onDismiss, true);
      window.removeEventListener("mousedown", dismissOutside, true);
    };
  }, [loading, onDismiss]);

  const create = () => {
    setLoading(true);
    setFailed(false);
    fetchLinkPreview(url)
      .then(onCard)
      .catch((err: unknown) => {
        console.error("Link preview failed", err);
        setFailed(true);
        setLoading(false);
      });
  };

  return createPortal(
    <div
      ref={rootRef}
      className="link-card-offer"
      style={{ left: Math.min(x, window.innerWidth - 260), top: y + 6 }}
      // Keep the editor's cursor where it is.
      onMouseDown={(event) => event.preventDefault()}
    >
      <button type="button" className="link-card-offer-button" onClick={create} disabled={loading}>
        <GlobeIcon />
        {loading ? t("linkCardLoading") : failed ? t("linkCardRetry") : t("linkCardCreate")}
      </button>
      {failed && <span className="link-card-offer-error">{t("linkCardFailed")}</span>}
    </div>,
    document.body,
  );
}
