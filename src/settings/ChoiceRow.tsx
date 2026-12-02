import type { ReactNode } from "react";

import { CheckIcon } from "../sidebar/icons";

/** One option of a settings radio group: a tile, a label and a check when chosen. */
export function ChoiceRow({
  selected,
  tile,
  label,
  description,
  onSelect,
}: {
  selected: boolean;
  tile: ReactNode;
  label: string;
  description?: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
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
