import type { ReactNode } from "react";

import { CheckIcon } from "../sidebar/icons";

/**
 * One option of a settings radio group, or with `multiple` of a list where
 * any number can be on: a tile, a label and a check when chosen.
 */
export function ChoiceRow({
  multiple = false,
  selected,
  tile,
  label,
  description,
  onSelect,
}: {
  multiple?: boolean;
  selected: boolean;
  tile: ReactNode;
  label: string;
  description?: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role={multiple ? "checkbox" : "radio"}
      aria-checked={selected}
      className={selected ? "setting-row choice-row selected" : "setting-row choice-row"}
      onClick={onSelect}
    >
      {tile}
      <span className="setting-row-text">
        <span className="setting-row-title">{label}</span>
        {description && <span className="settings-description">{description}</span>}
      </span>
      {selected && (
        <span className="choice-check">
          <CheckIcon />
        </span>
      )}
    </button>
  );
}
