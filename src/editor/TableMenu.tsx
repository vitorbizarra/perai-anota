import { cloneElement, type ReactElement, type ReactNode } from "react";
import type { TableContent } from "@blocknote/core";
import { TableHandlesExtension } from "@blocknote/core/extensions";
import {
  TableHandle,
  TableHandleMenu,
  TableHandlesController,
  useBlockNoteEditor,
  useComponentsContext,
  useExtensionState,
  type TableHandleMenuProps,
  type TableHandleProps,
} from "@blocknote/react";

import { t } from "../i18n";
import { canSortTable, sortTable, type SortDirection } from "./tableSort";

/**
 * The menus of a table's row and column handles: BlockNote's own, plus sorting
 * the rows by a column.
 */

function SortItems() {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>();
  const state = useExtensionState(TableHandlesExtension);
  if (!state || state.colIndex === undefined) return null;
  const { block, colIndex } = state;
  if (!canSortTable(block.content as TableContent<any, any>)) return null;
  const item = (direction: SortDirection, label: string) => (
    <Components.Generic.Menu.Item onClick={() => sortTable(editor, block.id, colIndex, direction)}>
      {label}
    </Components.Generic.Menu.Item>
  );
  return (
    <>
      {item("ascending", t("tableSortAscending"))}
      {item("descending", t("tableSortDescending"))}
    </>
  );
}

function HandleMenu(props: TableHandleMenuProps) {
  // Giving the menu children replaces BlockNote's items, and not all of them
  // are exported to be listed again: its own dropdown is taken and added to.
  const menu = TableHandleMenu(props) as ReactElement<{ children?: ReactNode }>;
  if (props.orientation !== "column") return menu;
  return cloneElement(
    menu,
    undefined,
    <>
      <SortItems />
      {menu.props.children}
    </>,
  );
}

function Handle(props: TableHandleProps) {
  return <TableHandle {...props} tableHandleMenu={HandleMenu as TableHandleProps["tableHandleMenu"]} />;
}

export function TableHandles() {
  return <TableHandlesController tableHandle={Handle} />;
}
