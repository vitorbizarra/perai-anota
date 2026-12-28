import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  combineByGroup,
  filterSuggestionItems,
  type BlockNoteEditor,
  type PartialBlock,
} from "@blocknote/core";
import { en as blockNoteEn, pt as blockNotePt } from "@blocknote/core/locales";
import {
  getDefaultReactSlashMenuItems,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import {
  getMultiColumnSlashMenuItems,
  locales as multiColumnLocales,
  multiColumnDropCursor,
} from "@blocknote/xl-multi-column";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

import { cleanUpUnusedMedia, mediaUrlsIn, resolveMediaUrl, saveMedia } from "../api/media";
import type { Label } from "../api/labels";
import type { Page, PageSummary } from "../api/pages";
import { getLanguage, t } from "../i18n";
import { ImageIcon, LockIcon, PageIcon, QuizIcon, RedoIcon, SigmaIcon, SmileIcon, TagIcon, UndoIcon } from "../sidebar/icons";
import { autosaver } from "./autosave";
import { BlockMenu } from "./BlockMenu";
import { useBlockSelection } from "./blockSelection";
import { normalizeBlocks } from "./normalizeContent";
import { countWords } from "./pageStats";
import { PageFooter } from "./PageFooter";
import { getMentionItems, mentionShouldOpen } from "./pageMentions";
import { isWebUrl, LinkCardOffer } from "./LinkCardOffer";
import { inlineToText } from "./plainText";
import type { LinkPreview } from "../api/media";
import { editorSchema, syntaxHighlighter } from "./schema";
import { codeIndent } from "./codeIndent";
import { IconContent } from "../ui/IconContent";
import { EmojiPicker } from "./EmojiPicker";
import { FindBar, type FindRequest } from "./FindBar";
import { PageOutline } from "./PageOutline";
import { PageCover, randomCover } from "./PageCover";
import { PageLabels, type LabelActions } from "./PageLabels";
import { withCurrentLinkTitles } from "./pageLinks";
import { openNextMathEditor } from "./math";
import { editNextQuiz } from "./Quiz";
import { editNextSecret } from "./SecretField";
import { TableHandles } from "./TableMenu";
import { insertTable } from "./tableWidth";
import { storeQuizOptions } from "./quizFormat";

interface PageEditorProps {
  /** Mount with `key={page.id}`: the editor reads `page.content` only once. */
  page: Page;
  /** Current title, owned by the parent so the sidebar can rename the open page. */
  title: string;
  onTitleChange: (id: number, title: string) => void;
  /** Current icon (emoji or uploaded image), owned by the parent like the title. */
  icon: string | null;
  onIconChange: (id: number, icon: string | null) => void;
  theme: "light" | "dark";
  /** Element in the page toolbar where the undo and redo buttons are shown. */
  historySlot: HTMLElement | null;
  /** Creates a subpage of this page, empty or with a title, and resolves to its id. */
  onCreateSubpage: (title?: string) => Promise<number | null>;
  /** Opens another page, such as a subpage just created from the slash menu. */
  onOpenPage: (id: number) => void;
  /** Sets or removes (null) the cover, owned by the parent like the icon. */
  onCoverChange: (id: number, cover: string | null, position: number) => void;
  /** The workspace's labels. */
  labels: Label[];
  /** Ids of the labels the page carries, owned by the parent like the title. */
  pageLabels: number[];
  /** Changes the page's labels; leave out on a read-only page. */
  labelActions?: LabelActions;
  /** The pages before and after this one in the sidebar, shown at its end. */
  previousPage?: PageSummary;
  nextPage?: PageSummary;
  /**
   * Shows the page without letting it change, such as a page in the trash: no
   * editing, menus, icon or cover actions, and nothing is ever saved.
   */
  readOnly?: boolean;
}

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const UNDO_SHORTCUT = IS_MAC ? "⌘Z" : "Ctrl+Z";
// BlockNote also accepts Ctrl+Shift+Z; Ctrl+Y is the usual one on Windows and Linux.
const REDO_SHORTCUT = IS_MAC ? "⇧⌘Z" : "Ctrl+Y";

type Command = Parameters<BlockNoteEditor["canExec"]>[0];

/** Commands of BlockNote's undo history extension (prosemirror-history). */
interface HistoryExtension {
  undoCommand: Command;
  redoCommand: Command;
}

function parseContent(content: string): PartialBlock[] | undefined {
  try {
    const parsed: unknown = JSON.parse(content);
    // BlockNote rejects an empty initialContent; undefined gives one empty paragraph.
    return Array.isArray(parsed) && parsed.length > 0
      ? normalizeBlocks(parsed as PartialBlock[])
      : undefined;
  } catch (error) {
    console.error("Failed to parse page content", error);
    return undefined;
  }
}

export function PageEditor(props: PageEditorProps) {
  const { page, title, onTitleChange, icon, onIconChange, theme, historySlot } = props;
  const { onCreateSubpage, onOpenPage, onCoverChange, readOnly = false } = props;
  const { labels, pageLabels } = props;
  const labelActions = readOnly ? undefined : props.labelActions;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [labelPickerOpen, setLabelPickerOpen] = useState(false);
  /** The find bar's latest Ctrl+F or Ctrl+H; null while it is closed. */
  const [findRequest, setFindRequest] = useState<FindRequest | null>(null);
  /** Counts edits, so the find bar looks again after each one. */
  const [revision, setRevision] = useState(0);
  /** A web address just pasted, offered as a card, and where to show the offer. */
  const [cardOffer, setCardOffer] = useState<{ url: string; blockId: string; x: number; y: number } | null>(
    null,
  );
  const hasLabels = labels.some((label) => pageLabels.includes(label.id));
  const initialContent = useMemo(() => parseContent(page.content), [page.content]);
  // Stored files this page used while open, so the ones removed from it can be
  // cleaned up when the user leaves.
  const mediaUrlsRef = useRef<Set<string> | null>(null);
  mediaUrlsRef.current ??= new Set(mediaUrlsIn(page.content));
  // The parent remounts the editor when the language changes (see App).
  const editor = useCreateBlockNote({
    schema: editorSchema,
    extensions: [syntaxHighlighter, codeIndent],
    dictionary:
      getLanguage() === "pt-BR"
        ? { ...blockNotePt, multi_column: multiColumnLocales.pt }
        : { ...blockNoteEn, multi_column: multiColumnLocales.en },
    // Dropping a block at the left or right edge of another puts them in columns.
    dropCursor: multiColumnDropCursor,
    // Advanced tables: merge and split cells, cell colors and header rows/columns.
    tables: { splitCells: true, cellBackgroundColor: true, cellTextColor: true, headers: true },
    initialContent,
    // Images, videos, audio and files are copied into the app's media folder.
    uploadFile: async (file) => {
      const url = await saveMedia(file);
      mediaUrlsRef.current?.add(url);
      return url;
    },
    resolveFileUrl: async (url) => resolveMediaUrl(url),
    // A web address pasted alone is offered as a card, right after it lands.
    pasteHandler: ({ event, editor: target, defaultPasteHandler }) => {
      const text = event.clipboardData?.getData("text/plain").trim() ?? "";
      const handled = defaultPasteHandler();
      if (isWebUrl(text)) {
        setTimeout(() => {
          const view = target.prosemirrorView;
          const coords = view.coordsAtPos(view.state.selection.from);
          setCardOffer({
            url: text,
            blockId: target.getTextCursorPosition().block.id,
            x: coords.left,
            y: coords.bottom,
          });
        });
      }
      return handled;
    },
  });
  const titleRef = useRef(title);
  const rootRef = useRef<HTMLDivElement>(null);
  // Selecting blocks with the mouse could delete them; a read-only page gets a
  // ref that is never attached, which leaves the feature off.
  const noSelectionRef = useRef<HTMLDivElement>(null);
  useBlockSelection(editor, readOnly ? noSelectionRef : rootRef);

  // Loading a page must never save it. Until the first real edit, ignore change
  // events whose document is identical to what was loaded.
  const initialDocument = useMemo(() => JSON.stringify(editor.document), [editor]);
  const editedRef = useRef(false);

  const scheduleSave = () => {
    editedRef.current = true;
    autosaver.schedule(page.id, {
      title: titleRef.current,
      blocks: withCurrentLinkTitles(editor.document, page.private),
    });
  };

  // Whether the undo and redo buttons are enabled; history only changes along
  // with the document, so it is re-read on every change.
  const history = editor.getExtension("history") as HistoryExtension | undefined;
  const readHistory = () => ({
    canUndo: history ? editor.canExec(history.undoCommand) : false,
    canRedo: history ? editor.canExec(history.redoCommand) : false,
  });
  const [historyState, setHistoryState] = useState(readHistory);

  const handleEditorChange = () => {
    setRevision((n) => n + 1);
    if (readOnly) return;
    setHistoryState(readHistory());
    if (!editedRef.current && JSON.stringify(editor.document) === initialDocument) return;
    scheduleSave();
  };

  const dismissCardOffer = useCallback(() => setCardOffer(null), []);

  const handleUndo = () => {
    editor.undo();
    editor.focus();
  };

  const handleRedo = () => {
    editor.redo();
    editor.focus();
  };

  // The editor handles Ctrl+Z and Ctrl+Y only while it has the focus. After a
  // click elsewhere, such as a block's ⋮⋮ menu or the sidebar, they still undo
  // and redo the open page, unless the focus is in a field with its own undo
  // (the title, a search box) or a dialog is open.
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      const redo = key === "y" || (key === "z" && event.shiftKey);
      if (key !== "z" && !redo) return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (document.querySelector("[role='dialog']")) return;
      event.preventDefault();
      if (redo) editor.redo();
      else editor.undo();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editor]);

  // Words and reading time, for the footer; re-counted after each edit.
  const words = useMemo(() => {
    const doc = editor.prosemirrorView.state.doc;
    return countWords(doc.textBetween(0, doc.content.size, " ", " "));
    // `revision` is not read: it changes with each edit, which is when to count again.
  }, [editor, revision]);

  /**
   * Puts the card where address `url` was pasted: in its place when it stood
   * alone. The card keeps the address as pasted.
   */
  const insertLinkCard = (blockId: string, url: string, preview: LinkPreview) => {
    setCardOffer(null);
    if (preview.image) mediaUrlsRef.current?.add(preview.image);
    const { title, description, image, siteName } = preview;
    const card = { type: "linkCard" as const, props: { href: url, title, description, image, siteName } };
    const block = editor.getBlock(blockId);
    if (!block) {
      editor.insertBlocks([card], editor.getTextCursorPosition().block, "after");
    } else if (block.type === "paragraph" && inlineToText(block.content).trim() === url) {
      editor.replaceBlocks([block], [card]);
    } else {
      editor.insertBlocks([card], block, "after");
    }
  };

  // Ctrl+F finds in the page, starting from the selected words if any; Ctrl+H
  // opens the bar with the replace row. The webview's own find is turned off
  // in shortcuts.ts.
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== "f" && key !== "h") return;
      if (document.querySelector("[role='dialog']")) return;
      event.preventDefault();
      const selected = editor.isFocused() ? editor.getSelectedText() : "";
      setFindRequest((previous) => ({
        query: selected.length <= 200 && !selected.includes("\n") ? selected : "",
        replace: key === "h",
        id: (previous?.id ?? 0) + 1,
      }));
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editor]);

  /** "/página": creates a subpage, links to it where the cursor is and opens it. */
  const createSubpageItem: DefaultReactSuggestionItem = {
    title: t("slashPageTitle"),
    subtext: t("slashPageSubtext"),
    aliases: t("slashPageAliases").split(","),
    group: editor.dictionary.slash_menu.paragraph.group,
    icon: <PageIcon />,
    onItemClick: () => {
      void onCreateSubpage().then((id) => {
        if (id === null) return;
        editor.insertInlineContent([{ type: "pageLink", props: { pageId: id, title: "" } }, " "]);
        onOpenPage(id);
      });
    },
  };

  /** "/fórmula": a formula on its own line, with its editor open. */
  const mathBlockItem: DefaultReactSuggestionItem = {
    title: t("slashMathTitle"),
    subtext: t("slashMathSubtext"),
    aliases: t("slashMathAliases").split(","),
    group: editor.dictionary.slash_menu.code_block.group,
    icon: <SigmaIcon />,
    onItemClick: () => {
      openNextMathEditor();
      const current = editor.getTextCursorPosition().block;
      const formula = { type: "math" as const, props: { latex: "" } };
      // An empty line becomes the formula; otherwise it goes after the line.
      if (current.type === "paragraph" && inlineToText(current.content).trim() === "") {
        editor.replaceBlocks([current], [formula]);
      } else {
        editor.insertBlocks([formula], current, "after");
      }
    },
  };

  /** A formula inside the sentence, with its editor open. */
  const inlineMathItem: DefaultReactSuggestionItem = {
    title: t("slashInlineMathTitle"),
    subtext: t("slashInlineMathSubtext"),
    aliases: t("slashInlineMathAliases").split(","),
    group: editor.dictionary.slash_menu.code_block.group,
    icon: <SigmaIcon />,
    onItemClick: () => {
      openNextMathEditor();
      editor.insertInlineContent([{ type: "inlineMath", props: { latex: "" } }, " "]);
    },
  };

  /** "/quiz": a question with alternatives, with its editor open. */
  const quizItem: DefaultReactSuggestionItem = {
    title: t("slashQuizTitle"),
    subtext: t("slashQuizSubtext"),
    aliases: t("slashQuizAliases").split(","),
    group: editor.dictionary.slash_menu.code_block.group,
    icon: <QuizIcon />,
    onItemClick: () => {
      editNextQuiz();
      const current = editor.getTextCursorPosition().block;
      const quiz = { type: "quiz" as const, props: { options: storeQuizOptions(["", ""]), correct: 0 } };
      // An empty line becomes the quiz; otherwise it goes after the line.
      if (current.type === "paragraph" && inlineToText(current.content).trim() === "") {
        editor.replaceBlocks([current], [quiz]);
      } else {
        editor.insertBlocks([quiz], current, "after");
      }
    },
  };

  /** "/segredo": a value kept encrypted, such as an API key, with its editor open. */
  const secretItem: DefaultReactSuggestionItem = {
    title: t("slashSecretTitle"),
    subtext: t("slashSecretSubtext"),
    aliases: t("slashSecretAliases").split(","),
    group: editor.dictionary.slash_menu.code_block.group,
    icon: <LockIcon />,
    onItemClick: () => {
      editNextSecret();
      const current = editor.getTextCursorPosition().block;
      const secret = { type: "secret" as const, props: { label: "", value: "" } };
      // An empty line becomes the field; otherwise it goes after the line.
      if (current.type === "paragraph" && inlineToText(current.content).trim() === "") {
        editor.replaceBlocks([current], [secret]);
      } else {
        editor.insertBlocks([secret], current, "after");
      }
    },
  };

  const getSlashMenuItems = async (query: string) => {
    const items = combineByGroup(
      getDefaultReactSlashMenuItems(editor),
      getMultiColumnSlashMenuItems(editor),
    );
    // Tables start with a header row and as wide as the page.
    const table = items.find((item) => (item as { key?: string }).key === "table");
    if (table) table.onItemClick = () => insertTable(editor);
    // Right after "Paragraph", inside the same group.
    const paragraph = editor.dictionary.slash_menu.paragraph.title;
    const index = items.findIndex((item) => item.title === paragraph) + 1;
    items.splice(index, 0, createSubpageItem);
    // Right after "Code block", inside the same group.
    const code = editor.dictionary.slash_menu.code_block.title;
    const codeIndex = items.findIndex((item) => item.title === code) + 1;
    items.splice(codeIndex > 0 ? codeIndex : items.length, 0, mathBlockItem, inlineMathItem, quizItem, secretItem);
    return filterSuggestionItems(items, query);
  };

  // "@" or "[[" and a few letters link to a page, or create one with that title.
  const getMentions = async (query: string) =>
    getMentionItems(editor, query, page.id, (title) => onCreateSubpage(title));

  // The title is one line of text that wraps: a pasted line break becomes a space.
  const handleTitleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    onTitleChange(page.id, event.target.value.replace(/\r?\n/g, " "));
  };

  // Grow the title's box to fit its wrapped lines, again when its width changes.
  const titleInputRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = titleInputRef.current;
    if (!input) return;
    const fit = () => {
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(input);
    return () => observer.disconnect();
  }, [title]);

  // Save whenever the title changes, whether typed here or renamed elsewhere.
  useEffect(() => {
    if (title === titleRef.current) return;
    titleRef.current = title;
    scheduleSave();
  });

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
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
    <div className={page.cover ? "page has-cover" : "page"}>
      {page.cover && (
        <PageCover
          cover={page.cover}
          position={page.coverPosition}
          onChange={(cover, position) => onCoverChange(page.id, cover, position)}
          readOnly={readOnly}
        />
      )}
      {cardOffer && !readOnly && (
        <LinkCardOffer
          url={cardOffer.url}
          x={cardOffer.x}
          y={cardOffer.y}
          onCard={(preview) => insertLinkCard(cardOffer.blockId, cardOffer.url, preview)}
          onDismiss={dismissCardOffer}
        />
      )}
      <PageOutline editor={editor} revision={revision} />
      {findRequest && (
        <FindBar
          editor={editor}
          request={findRequest}
          revision={revision}
          readOnly={readOnly}
          onClose={() => setFindRequest(null)}
        />
      )}
      <div className={page.fullWidth ? "page-editor full-width" : "page-editor"} ref={rootRef}>
        {historySlot &&
          !readOnly &&
          createPortal(
            <>
              <button
                type="button"
                className="toolbar-button"
                onClick={handleUndo}
                disabled={!historyState.canUndo}
                aria-label={t("undo")}
                title={`${t("undo")} (${UNDO_SHORTCUT})`}
              >
                <UndoIcon />
              </button>
              <button
                type="button"
                className="toolbar-button"
                onClick={handleRedo}
                disabled={!historyState.canRedo}
                aria-label={t("redo")}
                title={`${t("redo")} (${REDO_SHORTCUT})`}
              >
                <RedoIcon />
              </button>
            </>,
            historySlot,
          )}
        <div className={icon ? "page-header has-icon" : "page-header"}>
          {icon ? (
            <button
              type="button"
              className="page-icon"
              onClick={() => setPickerOpen(true)}
              disabled={readOnly}
              aria-label={t("changeIcon")}
              title={readOnly ? undefined : t("changeIcon")}
            >
              <IconContent icon={icon} />
            </button>
          ) : null}
          {!readOnly && (!icon || !page.cover || (!hasLabels && labelActions)) && (
            <div className="page-header-actions">
              {!icon && (
                <button type="button" className="add-icon" onClick={() => setPickerOpen(true)}>
                  <SmileIcon />
                  {t("addIcon")}
                </button>
              )}
              {!page.cover && (
                <button
                  type="button"
                  className="add-icon"
                  onClick={() => onCoverChange(page.id, randomCover(), 50)}
                >
                  <ImageIcon />
                  {t("addCover")}
                </button>
              )}
              {!hasLabels && labelActions && (
                <button type="button" className="add-icon" onClick={() => setLabelPickerOpen(true)}>
                  <TagIcon />
                  {t("addLabel")}
                </button>
              )}
            </div>
          )}
          {pickerOpen && (
            <EmojiPicker
              onSelect={(emoji) => onIconChange(page.id, emoji)}
              onRemove={icon ? () => onIconChange(page.id, null) : undefined}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
        <textarea
          ref={titleInputRef}
          className="page-title"
          rows={1}
          value={title}
          placeholder={t("titlePlaceholder")}
          onChange={handleTitleChange}
          onKeyDown={handleTitleKeyDown}
          readOnly={readOnly}
          aria-label={t("titlePlaceholder")}
        />
        <PageLabels
          all={labels}
          selected={pageLabels}
          actions={labelActions}
          pickerOpen={labelPickerOpen}
          onPickerOpenChange={setLabelPickerOpen}
        />
        <BlockNoteView
          editor={editor}
          theme={theme}
          onChange={handleEditorChange}
          editable={!readOnly}
          slashMenu={false}
          sideMenu={false}
          tableHandles={false}
        >
          {!readOnly && (
            <>
              <TableHandles />
              <SuggestionMenuController triggerCharacter="/" getItems={getSlashMenuItems} />
              <SuggestionMenuController
                triggerCharacter="@"
                getItems={getMentions}
                shouldOpen={mentionShouldOpen}
              />
              <SuggestionMenuController triggerCharacter="[[" getItems={getMentions} />
              <SideMenuController
                sideMenu={(props) => <SideMenu {...props} dragHandleMenu={BlockMenu} />}
              />
            </>
          )}
        </BlockNoteView>
        <PageFooter
          pageId={page.id}
          words={words}
          onOpenPage={onOpenPage}
          previousPage={props.previousPage}
          nextPage={props.nextPage}
        />
      </div>
    </div>
  );
}
