import { useEffect, useMemo, useRef, useState } from "react";
import {
  loadFrimousseData,
  searchEmojis,
  type FrimousseEmoji,
  type FrimousseEmojiData,
} from "@blocknote/core/emoji-data";

import { t } from "../i18n";

// Emoji names, keywords and categories in Portuguese, bundled with BlockNote
// (no network). Loaded once, on first use.
const EMOJI_LOCALE = "pt";
let dataPromise: Promise<FrimousseEmojiData> | null = null;

function loadEmojiData(): Promise<FrimousseEmojiData> {
  dataPromise ??= loadFrimousseData(EMOJI_LOCALE);
  return dataPromise;
}

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  /** Shown as a "remove" action when set. */
  onRemove?: () => void;
  onClose: () => void;
}

export function EmojiPicker({ onSelect, onRemove, onClose }: EmojiPickerProps) {
  const [data, setData] = useState<FrimousseEmojiData | null>(null);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadEmojiData()
      .then((loaded) => {
        if (!cancelled) setData(loaded);
      })
      .catch((error: unknown) => console.error("Failed to load emoji data", error));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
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

  const groups = useMemo(() => {
    if (!data) return [];
    if (query.trim()) {
      return [{ key: "results", label: null, emojis: searchEmojis(data.emojis, query, data.locale) }];
    }
    return data.categories.map((category) => ({
      key: String(category.index),
      label: category.label,
      emojis: data.emojis.filter((emoji) => emoji.category === category.index),
    }));
  }, [data, query]);

  const choose = (emoji: FrimousseEmoji) => {
    onSelect(emoji.emoji);
    onClose();
  };

  return (
    <div className="emoji-picker" ref={rootRef} role="dialog" aria-label={t("chooseIcon")}>
      <div className="emoji-picker-header">
        <input
          value={query}
          autoFocus
          placeholder={t("searchEmoji")}
          aria-label={t("searchEmoji")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && groups[0]?.emojis[0]) choose(groups[0].emojis[0]);
          }}
        />
        {onRemove && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              onRemove();
              onClose();
            }}
          >
            {t("removeIcon")}
          </button>
        )}
      </div>
      <div className="emoji-picker-body">
        {!data && <p className="emoji-picker-empty">{t("loadingPage")}</p>}
        {data && groups.every((group) => group.emojis.length === 0) && (
          <p className="emoji-picker-empty">{t("noEmojiFound")}</p>
        )}
        {groups.map(
          (group) =>
            group.emojis.length > 0 && (
              <section key={group.key}>
                {group.label && <h4>{group.label}</h4>}
                <div className="emoji-grid">
                  {group.emojis.map((emoji) => (
                    <button
                      key={emoji.emoji}
                      type="button"
                      title={emoji.label}
                      aria-label={emoji.label}
                      onClick={() => choose(emoji)}
                    >
                      {emoji.emoji}
                    </button>
                  ))}
                </div>
              </section>
            ),
        )}
      </div>
    </div>
  );
}
