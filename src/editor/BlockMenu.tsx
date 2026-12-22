import { useEffect } from "react";
import type { Block, BlockNoteEditor, PartialBlock } from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";
import {
  DragHandleMenu,
  getDefaultReactSlashMenuItems,
  TableColumnHeaderItem,
  TableRowHeaderItem,
  useBlockNoteEditor,
  useComponentsContext,
  useDictionary,
  useExtensionState,
  usePortalElement,
} from "@blocknote/react";

import { t } from "../i18n";
import {
  ConvertIcon,
  CopyIcon,
  DuplicateIcon,
  FitWidthIcon,
  PaletteIcon,
  PasteAboveIcon,
  PasteBelowIcon,
  ScissorsIcon,
  TrashIcon,
} from "../sidebar/icons";
import { requestBlockSelection } from "./blockSelection";
import { extractPlainText } from "./plainText";
import { fitTableToWidth } from "./tableWidth";

/**
 * The menu of the ⋮⋮ handle next to each block: BlockNote's own items (delete,
 * colors, table headers) plus turning the block into another type, duplicating
 * it and copying, cutting or pasting blocks. Every action applies to the
 * selected blocks when the handle's block is one of them.
 */

type AnyEditor = BlockNoteEditor<any, any, any>;
type AnyBlock = Block<any, any, any>;

/** Block types a text block can turn into, by slash menu item key. */
const TURN_INTO: Record<string, PartialBlock<any, any, any>> = {
  paragraph: { type: "paragraph" },
  heading: { type: "heading", props: { level: 1 } },
  heading_2: { type: "heading", props: { level: 2 } },
  heading_3: { type: "heading", props: { level: 3 } },
  bullet_list: { type: "bulletListItem" },
  numbered_list: { type: "numberedListItem" },
  check_list: { type: "checkListItem" },
  toggle_list: { type: "toggleListItem" },
  quote: { type: "quote" },
  code_block: { type: "codeBlock" },
};

/**
 * Blocks copied or cut from this menu, for "Paste above" and "Paste below". The system clipboard
 * gets them too, but the app may not read it back without asking.
 */
let copiedBlocks: PartialBlock<any, any, any>[] | null = null;

/** A copy of the blocks without their ids, so they can be inserted again. */
function withoutIds(blocks: readonly AnyBlock[]): PartialBlock<any, any, any>[] {
  return blocks.map(({ id: _id, children, ...rest }) => ({
    ...rest,
    children: withoutIds(children),
  }));
}

/** The selected blocks when `block` is one of them, otherwise `block` alone. */
function targetBlocks(editor: AnyEditor, block: AnyBlock): AnyBlock[] {
  const selected = editor.getSelection()?.blocks;
  return selected && selected.some((b) => b.id === block.id) ? selected : [block];
}

async function writeToClipboard(editor: AnyEditor, blocks: AnyBlock[]): Promise<void> {
  const html = editor.blocksToHTMLLossy(blocks);
  const text = extractPlainText(blocks);
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([text], { type: "text/plain" }),
    }),
  ]);
}

function copyBlocks(editor: AnyEditor, blocks: AnyBlock[]): void {
  copiedBlocks = withoutIds(blocks);
  writeToClipboard(editor, blocks).catch((err: unknown) => console.error("Copy failed", err));
}

function TurnIntoItem({ block }: { block: AnyBlock }) {
  const Components = useComponentsContext()!;
  const portalElement = usePortalElement();
  const editor = useBlockNoteEditor<any, any, any>();
  // Only blocks holding text can change type without losing it.
  if (!Array.isArray(block.content)) return null;
  const items = getDefaultReactSlashMenuItems(editor).filter(
    (item) => (item as { key?: string }).key! in TURN_INTO,
  );
  return (
    <Components.Generic.Menu.Root position="right" sub portalElement={portalElement}>
      <Components.Generic.Menu.Trigger sub>
        <Components.Generic.Menu.Item className="bn-menu-item" subTrigger icon={<ConvertIcon />}>
          {t("blockTurnInto")}
        </Components.Generic.Menu.Item>
      </Components.Generic.Menu.Trigger>
      <Components.Generic.Menu.Dropdown sub className="bn-menu-dropdown bn-turn-into-dropdown">
        {items.map((item) => {
          const key = (item as { key?: string }).key!;
          return (
            <Components.Generic.Menu.Item
              key={key}
              className="bn-menu-item"
              icon={item.icon}
              onClick={() => {
                editor.transact(() => {
                  for (const target of targetBlocks(editor, block)) {
                    if (Array.isArray(target.content)) editor.updateBlock(target, TURN_INTO[key]);
                  }
                });
              }}
            >
              {item.title}
            </Components.Generic.Menu.Item>
          );
        })}
      </Components.Generic.Menu.Dropdown>
    </Components.Generic.Menu.Root>
  );
}

/** BlockNote's colors, kept apart from its picker so the item has an icon like the rest. */
const COLORS = ["default", "gray", "brown", "red", "orange", "yellow", "green", "blue", "purple", "pink"] as const;

/** A colored "A", as BlockNote draws it, using its data-*-color styles. */
function ColorSwatch({ text, background }: { text?: string; background?: string }) {
  return (
    <div
      className="bn-color-icon block-menu-swatch"
      data-text-color={text ?? "default"}
      data-background-color={background ?? "default"}
    >
      A
    </div>
  );
}

function ColorsItem({ block }: { block: AnyBlock }) {
  const Components = useComponentsContext()!;
  const portalElement = usePortalElement();
  const editor = useBlockNoteEditor<any, any, any>();
  const dict = useDictionary();
  const hasText = typeof block.props?.textColor === "string";
  const hasBackground = typeof block.props?.backgroundColor === "string";
  if (!hasText && !hasBackground) return null;

  const setColor = (prop: "textColor" | "backgroundColor", color: string) => {
    editor.transact(() => {
      for (const target of targetBlocks(editor, block)) {
        if (typeof target.props?.[prop] === "string") editor.updateBlock(target, { props: { [prop]: color } });
      }
    });
  };

  const section = (prop: "textColor" | "backgroundColor", title: string) => (
    <>
      <Components.Generic.Menu.Label>{title}</Components.Generic.Menu.Label>
      {COLORS.map((color) => (
        <Components.Generic.Menu.Item
          key={prop + color}
          className="bn-menu-item"
          icon={prop === "textColor" ? <ColorSwatch text={color} /> : <ColorSwatch background={color} />}
          checked={block.props[prop] === color}
          onClick={() => setColor(prop, color)}
        >
          {dict.color_picker.colors[color]}
        </Components.Generic.Menu.Item>
      ))}
    </>
  );

  return (
    <Components.Generic.Menu.Root position="right" sub portalElement={portalElement}>
      <Components.Generic.Menu.Trigger sub>
        <Components.Generic.Menu.Item className="bn-menu-item" subTrigger icon={<PaletteIcon />}>
          {dict.drag_handle.colors_menuitem}
        </Components.Generic.Menu.Item>
      </Components.Generic.Menu.Trigger>
      <Components.Generic.Menu.Dropdown sub className="bn-menu-dropdown bn-color-picker-dropdown">
        {hasText && section("textColor", dict.color_picker.text_title)}
        {hasBackground && section("backgroundColor", dict.color_picker.background_title)}
      </Components.Generic.Menu.Dropdown>
    </Components.Generic.Menu.Root>
  );
}

/** Rendered inside the open menu: selects the block while the menu is open. */
function SelectOnOpen({ blockId }: { blockId: string }) {
  const editor = useBlockNoteEditor<any, any, any>();
  useEffect(() => requestBlockSelection(editor, blockId), [editor, blockId]);
  return null;
}

export function BlockMenu() {
  const Components = useComponentsContext()!;
  const dict = useDictionary();
  const editor = useBlockNoteEditor<any, any, any>();
  const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });

  if (block === undefined) return <DragHandleMenu />;

  const duplicate = () => {
    const blocks = targetBlocks(editor, block);
    const inserted = editor.insertBlocks(withoutIds(blocks), blocks[blocks.length - 1], "after");
    try {
      if (inserted.length > 0) editor.setSelection(inserted[0], inserted[inserted.length - 1]);
    } catch {
      // Blocks without text (e.g. images) cannot hold the selection.
    }
  };

  const cut = () => {
    const blocks = targetBlocks(editor, block);
    copyBlocks(editor, blocks);
    editor.removeBlocks(blocks);
  };

  const paste = (placement: "before" | "after") => {
    if (!copiedBlocks) return;
    const blocks = targetBlocks(editor, block);
    const reference = placement === "before" ? blocks[0] : blocks[blocks.length - 1];
    editor.insertBlocks(copiedBlocks, reference, placement);
  };

  return (
    <DragHandleMenu>
      <SelectOnOpen blockId={block.id} />
      <TurnIntoItem block={block} />
      <ColorsItem block={block} />
      {block.type === "table" && (
        <Components.Generic.Menu.Item
          className="bn-menu-item"
          icon={<FitWidthIcon />}
          onClick={() => fitTableToWidth(editor, block.id)}
        >
          {t("blockFitTable")}
        </Components.Generic.Menu.Item>
      )}
      <Components.Generic.Menu.Divider className="bn-menu-divider" />
      <Components.Generic.Menu.Item className="bn-menu-item" icon={<DuplicateIcon />} onClick={duplicate}>
        {t("blockDuplicate")}
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item
        className="bn-menu-item"
        icon={<CopyIcon />}
        onClick={() => copyBlocks(editor, targetBlocks(editor, block))}
      >
        {t("blockCopy")}
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item className="bn-menu-item" icon={<ScissorsIcon />} onClick={cut}>
        {t("blockCut")}
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item
        className="bn-menu-item"
        icon={<PasteAboveIcon />}
        onClick={() => paste("before")}
        disabled={copiedBlocks === null}
      >
        {t("blockPasteAbove")}
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item
        className="bn-menu-item"
        icon={<PasteBelowIcon />}
        onClick={() => paste("after")}
        disabled={copiedBlocks === null}
      >
        {t("blockPasteBelow")}
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Divider className="bn-menu-divider" />
      <Components.Generic.Menu.Item
        className="bn-menu-item block-menu-danger"
        icon={<TrashIcon />}
        onClick={() => editor.removeBlocks(targetBlocks(editor, block))}
      >
        {dict.drag_handle.delete_menuitem}
      </Components.Generic.Menu.Item>
      <TableRowHeaderItem>{dict.drag_handle.header_row_menuitem}</TableRowHeaderItem>
      <TableColumnHeaderItem>{dict.drag_handle.header_column_menuitem}</TableColumnHeaderItem>
    </DragHandleMenu>
  );
}
