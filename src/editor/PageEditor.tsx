import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import type { PartialBlock } from "@blocknote/core";
import { en as blockNoteEn, pt as blockNotePt } from "@blocknote/core/locales";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

import { cleanUpUnusedMedia, mediaUrlsIn, resolveMediaUrl, saveMedia } from "../api/media";
import type { Page } from "../api/pages";
import { getLanguage, t } from "../i18n";
import { autosaver } from "./autosave";
import { EmojiPicker } from "./EmojiPicker";

interface PageEditorProps {
  /** Mount with `key={page.id}`: the editor reads `page.content` only once. */
  page: Page;
  /** Current title, owned by the parent so the sidebar can rename the open page. */
  title: string;
  onTitleChange: (id: number, title: string) => void;
  /** Current emoji icon, owned by the parent like the title. */
  icon: string | null;
  onIconChange: (id: number, icon: string | null) => void;
  theme: "light" | "dark";
}

function parseContent(content: string): PartialBlock[] | undefined {
  try {
    const parsed: unknown = JSON.parse(content);
    // BlockNote rejects an empty initialContent; undefined gives one empty paragraph.
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as PartialBlock[]) : undefined;
  } catch (error) {
    console.error("Failed to parse page content", error);
    return undefined;
  }
}

export function PageEditor(props: PageEditorProps) {
  const { page, title, onTitleChange, icon, onIconChange, theme } = props;
  const [pickerOpen, setPickerOpen] = useState(false);
  const initialContent = useMemo(() => parseContent(page.content), [page.content]);
  // Stored files this page used while open, so the ones removed from it can be
  // cleaned up when the user leaves.
  const mediaUrlsRef = useRef<Set<string> | null>(null);
  mediaUrlsRef.current ??= new Set(mediaUrlsIn(page.content));
  // The parent remounts the editor when the language changes (see App).
  const editor = useCreateBlockNote({
    dictionary: getLanguage() === "pt-BR" ? blockNotePt : blockNoteEn,
    initialContent,
    // Images, videos, audio and files are copied into the app's media folder.
    uploadFile: async (file) => {
      const url = await saveMedia(file);
      mediaUrlsRef.current?.add(url);
      return url;
    },
    resolveFileUrl: async (url) => resolveMediaUrl(url),
  });
  const titleRef = useRef(title);

  // Loading a page must never save it. Until the first real edit, ignore change
  // events whose document is identical to what was loaded.
  const initialDocument = useMemo(() => JSON.stringify(editor.document), [editor]);
  const editedRef = useRef(false);

  const scheduleSave = () => {
    editedRef.current = true;
    autosaver.schedule(page.id, { title: titleRef.current, blocks: editor.document });
  };

  const handleEditorChange = () => {
    if (!editedRef.current && JSON.stringify(editor.document) === initialDocument) return;
    scheduleSave();
  };

  const handleTitleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onTitleChange(page.id, event.target.value);
  };

  // Save whenever the title changes, whether typed here or renamed elsewhere.
  useEffect(() => {
    if (title === titleRef.current) return;
    titleRef.current = title;
    scheduleSave();
  });

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      editor.focus();
    }
  };

  // Write pending edits as soon as the user leaves this page. Then clean up the
  // files of images, videos and audio removed from it: undo could restore them
  // only while the page was open.
  useEffect(() => {
    const id = page.id;
    const mediaUrls = mediaUrlsRef.current;
    return () => {
      void autosaver.flush(id).then((saved) => {
        if (!saved || !mediaUrls || mediaUrls.size === 0) return;
        cleanUpUnusedMedia(mediaUrls).catch((e) => console.error("Media cleanup failed", e));
      });
    };
  }, [page.id]);

  return (
    <div className="page-editor">
      <div className={icon ? "page-header has-icon" : "page-header"}>
        {icon ? (
          <button
            type="button"
            className="page-icon"
            onClick={() => setPickerOpen(true)}
            aria-label={t("changeIcon")}
            title={t("changeIcon")}
          >
            {icon}
          </button>
        ) : (
          <button type="button" className="add-icon" onClick={() => setPickerOpen(true)}>
            {t("addIcon")}
          </button>
        )}
        {pickerOpen && (
          <EmojiPicker
            onSelect={(emoji) => onIconChange(page.id, emoji)}
            onRemove={icon ? () => onIconChange(page.id, null) : undefined}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </div>
      <input
        className="page-title"
        value={title}
        placeholder={t("titlePlaceholder")}
        onChange={handleTitleChange}
        onKeyDown={handleTitleKeyDown}
        aria-label={t("titlePlaceholder")}
      />
      <BlockNoteView editor={editor} theme={theme} onChange={handleEditorChange} />
    </div>
  );
}
