import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import type { PartialBlock } from "@blocknote/core";
import { pt } from "@blocknote/core/locales";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

import type { Page } from "../api/pages";
import { t } from "../i18n";
import { autosaver } from "./autosave";

interface PageEditorProps {
  /** Mount with `key={page.id}`: the editor reads `page` only once. */
  page: Page;
  onTitleChange: (id: number, title: string) => void;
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

export function PageEditor({ page, onTitleChange }: PageEditorProps) {
  const initialContent = useMemo(() => parseContent(page.content), [page.content]);
  const editor = useCreateBlockNote({ dictionary: pt, initialContent });
  const [title, setTitle] = useState(page.title);
  const titleRef = useRef(page.title);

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
    const value = event.target.value;
    titleRef.current = value;
    setTitle(value);
    onTitleChange(page.id, value);
    scheduleSave();
  };

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      editor.focus();
    }
  };

  // Write pending edits as soon as the user leaves this page.
  useEffect(() => {
    const id = page.id;
    return () => void autosaver.flush(id);
  }, [page.id]);

  return (
    <div className="page-editor">
      <input
        className="page-title"
        value={title}
        placeholder={t("titlePlaceholder")}
        onChange={handleTitleChange}
        onKeyDown={handleTitleKeyDown}
        aria-label={t("titlePlaceholder")}
      />
      <BlockNoteView editor={editor} onChange={handleEditorChange} />
    </div>
  );
}
