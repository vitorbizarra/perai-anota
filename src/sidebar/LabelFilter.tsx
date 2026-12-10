import { useEffect, useRef, useState } from "react";

import type { Label } from "../api/labels";
import { labelStyle } from "../editor/PageLabels";
import { format, t } from "../i18n";
import { CheckIcon, CloseIcon, TagIcon } from "./icons";

interface LabelFilterButtonProps {
  labels: readonly Label[];
  /** Ids of the labels the tree is filtered by. */
  selected: readonly number[];
  onChange: (selected: number[]) => void;
}

/** Button in the pages heading that opens the list of labels to filter by. */
export function LabelFilterButton({ labels, selected, onChange }: LabelFilterButtonProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const toggle = (id: number) =>
    onChange(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]);

  return (
    <span className="label-filter" ref={rootRef}>
      <button
        type="button"
        className={selected.length > 0 ? "icon-button active" : "icon-button"}
        onClick={() => setOpen((current) => !current)}
        aria-label={t("filterByLabel")}
        title={t("filterByLabel")}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <TagIcon />
      </button>
      {open && (
        <div className="menu label-filter-menu" role="menu" aria-label={t("filterByLabel")}>
          <div className="menu-label">{t("filterByLabel")}</div>
          {labels.map((label) => {
            const checked = selected.includes(label.id);
            return (
              <button
                key={label.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                onClick={() => toggle(label.id)}
              >
                <span className="label-dot" style={labelStyle(label.color)} />
                <span className="menu-item-text">{label.name}</span>
                {checked && (
                  <span className="menu-item-check">
                    <CheckIcon />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}

interface ActiveLabelFilterProps {
  /** The labels the tree is filtered by. */
  labels: readonly Label[];
  onRemove: (id: number) => void;
  onClear: () => void;
}

/** The labels being filtered by, as badges above the tree. */
export function ActiveLabelFilter({ labels, onRemove, onClear }: ActiveLabelFilterProps) {
  return (
    <div className="label-filter-active">
      {labels.map((label) => (
        <span key={label.id} className="label-badge" style={labelStyle(label.color)}>
          <span className="label-badge-name">{label.name}</span>
          <button
            type="button"
            className="label-badge-remove"
            onClick={() => onRemove(label.id)}
            aria-label={format("removeLabelFilter", { name: label.name })}
            title={format("removeLabelFilter", { name: label.name })}
          >
            <CloseIcon />
          </button>
        </span>
      ))}
      <button type="button" className="label-filter-clear" onClick={onClear}>
        {t("clearLabelFilter")}
      </button>
    </div>
  );
}
