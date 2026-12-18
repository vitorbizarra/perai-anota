import { useEffect, useMemo, useRef, useState } from "react";
import {
  loadFrimousseData,
  searchEmojis,
  type FrimousseEmoji,
  type FrimousseEmojiData,
} from "@blocknote/core/emoji-data";

import { saveMedia } from "../api/media";
import { getLanguage, t, type MessageKey } from "../i18n";
import { translateError } from "../i18n/errors";
import { ShuffleIcon, TrashIcon, UploadIcon } from "../sidebar/icons";
import { supportedEmojiVersion } from "./emojiSupport";
import { IS_MOBILE } from "../platform";

// Emoji names and keywords in the UI language, bundled with BlockNote (no
// network). Each language is loaded once, on first use.
const dataPromises = new Map<string, Promise<FrimousseEmojiData>>();

function loadEmojiData(): Promise<FrimousseEmojiData> {
  const emojiLocale = getLanguage() === "pt-BR" ? "pt" : "en";
  let promise = dataPromises.get(emojiLocale);
  if (!promise) {
    promise = loadFrimousseData(emojiLocale);
    dataPromises.set(emojiLocale, promise);
  }
  return promise;
}

// Windows has no glyphs for country flags and draws them as two letters, which
// looks broken and does not fit the grid, so they are hidden there.
const HIDE_COUNTRY_FLAGS = /Windows/.test(navigator.userAgent);

/**
 * Tab icon and label for each emoji category. Keys are Unicode emoji group
 * numbers, as used by `FrimousseEmoji.category`: group 2 ("Component", skin
 * tone modifiers) has no pickable emojis, so the numbers skip it.
 */
const CATEGORY_TABS = new Map<number, { icon: string; label: MessageKey }>([
  [0, { icon: "😀", label: "emojiCategorySmileys" }],
  [1, { icon: "👋", label: "emojiCategoryPeople" }],
  [3, { icon: "🐻", label: "emojiCategoryAnimals" }],
  [4, { icon: "🍔", label: "emojiCategoryFood" }],
  [5, { icon: "✈️", label: "emojiCategoryTravel" }],
  [6, { icon: "⚽", label: "emojiCategoryActivities" }],
  [7, { icon: "💡", label: "emojiCategoryObjects" }],
  [8, { icon: "❤️", label: "emojiCategorySymbols" }],
  [9, { icon: "🏁", label: "emojiCategoryFlags" }],
]);

const RECENT_KEY = "perai-anota.emoji.recent";
const MAX_RECENT = 20;

function loadRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((e) => typeof e === "string") : [];
  } catch {
    return [];
  }
}

function rememberRecent(emoji: string): void {
  const recent = [emoji, ...loadRecent().filter((e) => e !== emoji)].slice(0, MAX_RECENT);
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
}

interface Section {
  key: string;
  icon: string;
  label: string;
  emojis: FrimousseEmoji[];
}

/** Largest image accepted as an icon; icons are shown small, so this is plenty. */
const MAX_ICON_IMAGE_BYTES = 5 * 1024 * 1024;

interface EmojiPickerProps {
  /** Receives an emoji, or the `perai-media://` URL of an uploaded image. */
  onSelect: (icon: string) => void;
  /** Shown as a "remove" action when set. */
  onRemove?: () => void;
  onClose: () => void;
}

export function EmojiPicker({ onSelect, onRemove, onClose }: EmojiPickerProps) {
  const [data, setData] = useState<FrimousseEmojiData | null>(null);
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [recent] = useState(loadRecent);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());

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

  const emojis = useMemo(
    () => {
      if (!data) return [];
      // Hide emojis newer than the system font can draw (shown as boxes otherwise).
      const maxVersion = supportedEmojiVersion();
      return data.emojis.filter(
        (e) => e.version <= maxVersion && !(HIDE_COUNTRY_FLAGS && e.countryFlag),
      );
    },
    [data],
  );

  const sections = useMemo<Section[]>(() => {
    if (!data) return [];
    const byEmoji = new Map(emojis.map((e) => [e.emoji, e]));
    const recentEmojis = recent.flatMap((e) => byEmoji.get(e) ?? []);
    const categories = data.categories.map((category) => {
      const tab = CATEGORY_TABS.get(category.index);
      return {
        key: `category-${category.index}`,
        icon: tab?.icon ?? "•",
        label: tab ? t(tab.label) : category.label,
        emojis: emojis.filter((e) => e.category === category.index),
      };
    });
    const recentSection = { key: "recent", icon: "🕘", label: t("emojiRecent"), emojis: recentEmojis };
    return [recentSection, ...categories].filter((s) => s.emojis.length > 0);
  }, [data, emojis, recent]);

  const results = useMemo(
    () => (data && query.trim() ? searchEmojis(emojis, query, data.locale) : null),
    [data, emojis, query],
  );

  // Highlight the tab of the section currently at the top of the list.
  const handleScroll = () => {
    const body = bodyRef.current;
    if (!body || results) return;
    let current = sections[0]?.key ?? null;
    for (const section of sections) {
      const element = sectionRefs.current.get(section.key);
      // Offsets are relative to the body, which is the sections' offset parent.
      if (element && element.offsetTop <= body.scrollTop + 4) current = section.key;
    }
    setActiveKey(current);
  };

  const jumpTo = (key: string) => {
    setQuery("");
    setActiveKey(key);
    // Wait for the list to render if a search was showing.
    requestAnimationFrame(() => {
      const body = bodyRef.current;
      const element = sectionRefs.current.get(key);
      if (body && element) body.scrollTop = element.offsetTop;
    });
  };

  const choose = (emoji: string) => {
    rememberRecent(emoji);
    onSelect(emoji);
    onClose();
  };

  const chooseImage = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setUploadError(t("errorIconNotImage"));
      return;
    }
    if (file.size > MAX_ICON_IMAGE_BYTES) {
      setUploadError(t("errorIconTooLarge"));
      return;
    }
    setUploading(true);
    try {
      onSelect(await saveMedia(file));
      onClose();
    } catch (error) {
      console.error("Failed to save the icon image", error);
      setUploadError(translateError(error));
      setUploading(false);
    }
  };

  const chooseRandom = () => {
    if (emojis.length > 0) choose(emojis[Math.floor(Math.random() * emojis.length)].emoji);
  };

  const renderGrid = (list: FrimousseEmoji[]) => (
    <div className="emoji-grid">
      {list.map((emoji) => (
        <button
          key={emoji.emoji}
          type="button"
          title={emoji.label}
          aria-label={emoji.label}
          onClick={() => choose(emoji.emoji)}
        >
          {emoji.emoji}
        </button>
      ))}
    </div>
  );

  const currentKey = activeKey ?? sections[0]?.key;

  return (
    <div className="emoji-picker" ref={rootRef} role="dialog" aria-label={t("chooseIcon")}>
      <div className="emoji-picker-header">
        <input
          className="input"
          value={query}
          // On a phone the keyboard would cover the list, which is tapped more than searched.
          autoFocus={!IS_MOBILE}
          placeholder={t("searchEmoji")}
          aria-label={t("searchEmoji")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && results?.[0]) choose(results[0].emoji);
          }}
        />
        <button type="button" className="emoji-picker-action" onClick={chooseRandom} disabled={!data}>
          <ShuffleIcon />
          {t("randomEmoji")}
        </button>
        <button
          type="button"
          className="emoji-picker-action"
          title={t("uploadIconTitle")}
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          <UploadIcon />
          {t("uploadIcon")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml"
          hidden
          onChange={(event) => {
            void chooseImage(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {onRemove && (
          <button
            type="button"
            className="emoji-picker-action"
            onClick={() => {
              onRemove();
              onClose();
            }}
          >
            <TrashIcon />
            {t("removeIcon")}
          </button>
        )}
      </div>

      {uploadError && (
        <p className="emoji-picker-error" role="alert">
          {uploadError}
        </p>
      )}

      <div className="emoji-tabs" role="tablist" aria-label={t("emojiCategories")}>
        {sections.map((section) => (
          <button
            key={section.key}
            type="button"
            role="tab"
            aria-selected={!results && section.key === currentKey}
            className={!results && section.key === currentKey ? "active" : undefined}
            title={section.label}
            aria-label={section.label}
            onClick={() => jumpTo(section.key)}
          >
            {section.icon}
          </button>
        ))}
      </div>

      <div className="emoji-picker-body" ref={bodyRef} onScroll={handleScroll}>
        {!data && <p className="emoji-picker-empty">{t("loadingPage")}</p>}
        {results ? (
          results.length > 0 ? (
            <section>
              <h4>{t("emojiResults")}</h4>
              {renderGrid(results)}
            </section>
          ) : (
            <p className="emoji-picker-empty">{t("noEmojiFound")}</p>
          )
        ) : (
          sections.map((section) => (
            <section
              key={section.key}
              ref={(element) => {
                if (element) sectionRefs.current.set(section.key, element);
                else sectionRefs.current.delete(section.key);
              }}
            >
              <h4>{section.label}</h4>
              {renderGrid(section.emojis)}
            </section>
          ))
        )}
      </div>
    </div>
  );
}
