import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { resolveMediaUrl, saveMedia } from "../api/media";
import { format, t } from "../i18n";
import { translateError } from "../i18n/errors";
import { ArrowsMoveIcon, CheckIcon, CloseIcon, ImageIcon, TrashIcon } from "../sidebar/icons";
import { isImageIcon } from "../ui/IconContent";
import { IS_MOBILE } from "../platform";

/** Backgrounds offered in the cover gallery, stored as `preset:<name>`. */
export const COVER_PRESETS: Record<string, string> = {
  sunset: "linear-gradient(135deg, #ff9a8b 0%, #ff6a88 55%, #ff99ac 100%)",
  sakura: "linear-gradient(135deg, #fbc2eb 0%, #f6a5c0 50%, #a18cd1 100%)",
  flamingo: "linear-gradient(135deg, #f857a6 0%, #ff5858 100%)",
  peach: "linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)",
  lavender: "linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%)",
  ocean: "linear-gradient(135deg, #2193b0 0%, #6dd5ed 100%)",
  aurora: "linear-gradient(135deg, #00c9ff 0%, #92fe9d 100%)",
  mint: "linear-gradient(135deg, #d4fc79 0%, #96e6a1 100%)",
  forest: "linear-gradient(135deg, #134e5e 0%, #71b280 100%)",
  night: "linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)",
  rose: "#f4c2d7",
  sand: "#eadbc8",
  sky: "#bfdcf5",
  sage: "#c9dcc3",
  slate: "#475569",
  ink: "#1f2937",
};

const PRESET_PREFIX = "preset:";
/** Largest image accepted as a cover. */
const MAX_COVER_BYTES = 10 * 1024 * 1024;

/** A gallery cover at random, for "Add cover". */
export function randomCover(): string {
  const names = Object.keys(COVER_PRESETS);
  return `${PRESET_PREFIX}${names[Math.floor(Math.random() * names.length)]}`;
}

function presetBackground(cover: string): string {
  // Unknown presets (e.g. from a newer version) get a neutral background.
  return COVER_PRESETS[cover.slice(PRESET_PREFIX.length)] ?? "var(--bg-selected)";
}

interface PageCoverProps {
  cover: string;
  position: number;
  /** A new cover (or null to remove it) and the position of a cover image. */
  onChange: (cover: string | null, position: number) => void;
  /** Shows the cover without its change, reposition and remove actions. */
  readOnly?: boolean;
}

/** The banner at the top of a page, with its change, reposition and remove actions. */
export function PageCover({ cover, position, onChange, readOnly = false }: PageCoverProps) {
  const isImage = isImageIcon(cover);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** Position shown while repositioning; null when not repositioning. */
  const [draft, setDraft] = useState<number | null>(null);
  const bannerRef = useRef<HTMLDivElement>(null);

  // Escape leaves repositioning without saving.
  useEffect(() => {
    if (draft === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDraft(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [draft]);

  // Pointer events, so a finger drags the image as a mouse does.
  const startDrag = (event: PointerEvent) => {
    if (draft === null || event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    const height = bannerRef.current?.clientHeight ?? 1;
    const startY = event.clientY;
    const startPosition = draft;
    const handleMove = (move: globalThis.PointerEvent) => {
      if (move.pointerId !== event.pointerId) return;
      // Dragging the image down shows more of its top, as in Notion.
      const next = startPosition - ((move.clientY - startY) / height) * 100;
      setDraft(Math.min(100, Math.max(0, next)));
    };
    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const shownPosition = draft ?? position;
  const style: CSSProperties = isImage ? {} : { background: presetBackground(cover) };

  return (
    <div
      className={draft === null ? "page-cover" : "page-cover is-repositioning"}
      ref={bannerRef}
      style={style}
      onPointerDown={startDrag}
    >
      {isImage && (
        <img
          src={resolveMediaUrl(cover)}
          alt=""
          draggable={false}
          style={{ objectPosition: `center ${shownPosition}%` }}
        />
      )}

      {readOnly ? null : draft !== null ? (
        <>
          <span className="page-cover-hint">{t("coverDragHint")}</span>
          <div className="page-cover-controls is-visible">
            <button
              type="button"
              onClick={() => {
                onChange(cover, Math.round(draft * 10) / 10);
                setDraft(null);
              }}
            >
              <CheckIcon />
              {t("savePosition")}
            </button>
            <button type="button" onClick={() => setDraft(null)}>
              <CloseIcon />
              {t("cancel")}
            </button>
          </div>
        </>
      ) : (
        <div className={pickerOpen ? "page-cover-controls is-visible" : "page-cover-controls"}>
          <button type="button" onClick={() => setPickerOpen((open) => !open)}>
            <ImageIcon />
            {t("changeCover")}
          </button>
          {isImage && (
            <button type="button" onClick={() => setDraft(position)}>
              <ArrowsMoveIcon />
              {t("repositionCover")}
            </button>
          )}
          <button type="button" onClick={() => onChange(null, 50)}>
            <TrashIcon />
            {t("removeCover")}
          </button>
        </div>
      )}

      {pickerOpen && (
        <CoverPicker
          current={cover}
          onSelect={(next) => onChange(next, 50)}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}

/** The gallery of preset covers and the image upload. */
function CoverPicker({
  current,
  onSelect,
  onClose,
}: {
  current: string;
  onSelect: (cover: string) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    const handlePointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement;
      // The toggle button closes it by itself.
      if (rootRef.current?.contains(target) || target.closest(".page-cover-controls")) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError(t("errorIconNotImage"));
      return;
    }
    if (file.size > MAX_COVER_BYTES) {
      setError(t("errorCoverTooLarge"));
      return;
    }
    setUploading(true);
    try {
      onSelect(await saveMedia(file));
      onClose();
    } catch (err) {
      console.error("Failed to save the cover image", err);
      setError(translateError(err));
      setUploading(false);
    }
  };

  return (
    <div
      className="cover-picker"
      ref={rootRef}
      role="dialog"
      aria-label={t("changeCover")}
      // Clicks here must not start repositioning or a block selection.
      onMouseDown={(event) => event.stopPropagation()}
    >
      <span className="cover-picker-title">{t("coverGallery")}</span>
      <div className="cover-picker-grid">
        {Object.entries(COVER_PRESETS).map(([name, background], index) => {
          const value = `${PRESET_PREFIX}${name}`;
          const label = format("coverPreset", { number: String(index + 1) });
          return (
            <button
              key={name}
              type="button"
              className={value === current ? "cover-swatch selected" : "cover-swatch"}
              style={{ background }}
              aria-label={label}
              title={label}
              onClick={() => {
                onSelect(value);
                onClose();
              }}
            />
          );
        })}
      </div>

      {/* Click to choose an image, or drop one here. */}
      <button
        type="button"
        className={dragOver ? "cover-upload is-drag-over" : "cover-upload"}
        disabled={uploading}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          void upload(event.dataTransfer.files[0]);
        }}
      >
        <span className="icon-tile">
          <ImageIcon />
        </span>
        <span className="cover-upload-text">
          <span className="cover-upload-title">{uploading ? t("coverUploading") : t("coverUpload")}</span>
          <span className="settings-description">{t(IS_MOBILE ? "coverUploadHintMobile" : "coverUploadHint")}</span>
        </span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
        hidden
        onChange={(event) => {
          void upload(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {error && (
        <p className="cover-picker-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
