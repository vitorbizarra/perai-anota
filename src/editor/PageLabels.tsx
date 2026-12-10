import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { MAX_LABEL_LENGTH, type Label } from "../api/labels";
import { WORKSPACE_COLORS } from "../api/workspaces";
import { format, t, type MessageKey } from "../i18n";
import {
  ArrowLeftIcon,
  CheckIcon,
  CloseIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from "../sidebar/icons";

/** Changes to a workspace label, wherever it is edited from. */
export interface LabelEditActions {
  /** Renames and recolors a label; resolves to whether it worked. */
  onUpdate: (id: number, name: string, color: string) => Promise<boolean>;
  /** Asks, then deletes a label everywhere; resolves to whether it was deleted. */
  onDelete: (label: Label) => Promise<boolean>;
}

/** What the page's label row can change; all of it lives in the app. */
export interface LabelActions extends LabelEditActions {
  /** Replaces the page's labels. */
  onChange: (labelIds: number[]) => void;
  /** Creates a workspace label; resolves to null when it failed. */
  onCreate: (name: string, color: string) => Promise<Label | null>;
}

interface PageLabelsProps {
  /** The workspace's labels. */
  all: Label[];
  /** Ids of the labels the page carries. */
  selected: number[];
  /** Missing on a read-only page: the badges are shown but cannot change. */
  actions?: LabelActions;
  pickerOpen: boolean;
  onPickerOpenChange: (open: boolean) => void;
}

/** Colors given in turn to new labels: the colorful ones, without gray. */
const COLOR_ROTATION = Object.keys(WORKSPACE_COLORS).filter((key) => key !== "gray");

/** The badge colors, from a `WORKSPACE_COLORS` key. */
export function labelStyle(color: string): CSSProperties {
  return { "--label-color": WORKSPACE_COLORS[color] ?? WORKSPACE_COLORS.gray } as CSSProperties;
}

/** Labels shown after the most dots this shows; the rest are counted as "+N". */
const MAX_DOTS = 3;

/** A page's labels as small colored dots, for lists of pages. */
export function LabelDots({ labels }: { labels: readonly Label[] }) {
  if (labels.length === 0) return null;
  return (
    <span className="label-dots" aria-label={labels.map((l) => l.name).join(", ")}>
      {labels.slice(0, MAX_DOTS).map((label) => (
        <span key={label.id} className="label-dot" style={labelStyle(label.color)} />
      ))}
      {labels.length > MAX_DOTS && <span className="label-dots-more">+{labels.length - MAX_DOTS}</span>}
    </span>
  );
}

/** Lowercase, without accents, so "acao" finds "Ação". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** The labels a page carries, as badges under its title, with their picker. */
export function PageLabels(props: PageLabelsProps) {
  const { all, selected, actions, pickerOpen, onPickerOpenChange } = props;
  const chosen = all.filter((label) => selected.includes(label.id));
  if (chosen.length === 0 && !(pickerOpen && actions)) return null;

  const remove = (id: number) => actions?.onChange(selected.filter((other) => other !== id));

  return (
    <div className="page-labels">
      {chosen.map((label) => (
        <span key={label.id} className="label-badge" style={labelStyle(label.color)}>
          {actions ? (
            <>
              <button
                type="button"
                className="label-badge-name"
                onClick={() => onPickerOpenChange(true)}
                title={t("editPageLabels")}
              >
                {label.name}
              </button>
              <button
                type="button"
                className="label-badge-remove"
                onClick={() => remove(label.id)}
                aria-label={format("removeLabel", { name: label.name })}
                title={format("removeLabel", { name: label.name })}
              >
                <CloseIcon />
              </button>
            </>
          ) : (
            <span className="label-badge-name">{label.name}</span>
          )}
        </span>
      ))}
      {actions && chosen.length > 0 && (
        <button
          type="button"
          className="label-add"
          onClick={() => onPickerOpenChange(true)}
          aria-label={t("addLabel")}
          title={t("addLabel")}
        >
          <PlusIcon />
        </button>
      )}
      {actions && pickerOpen && (
        <LabelPicker
          all={all}
          selected={selected}
          actions={actions}
          onClose={() => onPickerOpenChange(false)}
        />
      )}
    </div>
  );
}

interface LabelPickerProps {
  all: Label[];
  selected: number[];
  actions: LabelActions;
  onClose: () => void;
}

/** A row of the picker's list: a label, or the "create" action. */
type Option = { kind: "label"; label: Label } | { kind: "create"; name: string };

function LabelPicker({ all, selected, actions, onClose }: LabelPickerProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<Label | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Clicks outside close the picker, except in a dialog it opened (the
  // confirmation to delete a label).
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Element;
      if (rootRef.current?.contains(target) || target.closest?.(".modal-backdrop")) return;
      onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [onClose]);

  const trimmed = query.trim().slice(0, MAX_LABEL_LENGTH);
  const options = useMemo<Option[]>(() => {
    const wanted = fold(trimmed);
    const matches: Option[] = all
      .filter((label) => fold(label.name).includes(wanted))
      .map((label) => ({ kind: "label", label }));
    const exact = all.some((label) => label.name.toLowerCase() === trimmed.toLowerCase());
    if (trimmed && !exact) matches.push({ kind: "create", name: trimmed });
    return matches;
  }, [all, trimmed]);
  const activeIndex = Math.min(active, options.length - 1);
  const nextColor = COLOR_ROTATION[all.length % COLOR_ROTATION.length];

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const choose = async (option: Option) => {
    if (option.kind === "label") {
      const id = option.label.id;
      actions.onChange(
        selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id],
      );
      return;
    }
    const created = await actions.onCreate(option.name, nextColor);
    if (!created) return;
    actions.onChange([...selected, created.id]);
    setQuery("");
    setActive(0);
    searchRef.current?.focus();
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + options.length) % options.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) void choose(option);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  if (editing) {
    return (
      <div className="label-picker" ref={rootRef}>
        <LabelEditor
          // Remount when another label is edited, to reset the fields.
          key={editing.id}
          label={editing}
          actions={actions}
          onDone={() => {
            setEditing(null);
            requestAnimationFrame(() => searchRef.current?.focus());
          }}
        />
      </div>
    );
  }

  return (
    <div className="label-picker" ref={rootRef} role="dialog" aria-label={t("labels")}>
      <div className="label-picker-search">
        <input
          ref={searchRef}
          className="input"
          value={query}
          maxLength={MAX_LABEL_LENGTH}
          placeholder={t("labelSearchPlaceholder")}
          aria-label={t("labelSearchPlaceholder")}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={handleSearchKeyDown}
          autoFocus
        />
      </div>
      <div className="label-picker-list" ref={listRef} role="listbox" aria-multiselectable>
        {options.length === 0 && <p className="label-picker-empty">{t("labelsEmpty")}</p>}
        {options.map((option, index) =>
          option.kind === "label" ? (
            <div
              key={option.label.id}
              className={index === activeIndex ? "label-option active" : "label-option"}
              data-index={index}
              onMouseEnter={() => setActive(index)}
            >
              <button
                type="button"
                className="label-option-main"
                role="option"
                aria-selected={selected.includes(option.label.id)}
                onClick={() => void choose(option)}
              >
                <span className="label-dot" style={labelStyle(option.label.color)} />
                <span className="label-option-name">{option.label.name}</span>
                {selected.includes(option.label.id) && (
                  <span className="label-option-check">
                    <CheckIcon />
                  </span>
                )}
              </button>
              <button
                type="button"
                className="label-option-edit"
                onClick={() => setEditing(option.label)}
                aria-label={t("editLabel")}
                title={t("editLabel")}
              >
                <PencilIcon />
              </button>
            </div>
          ) : (
            <div
              key="create"
              className={index === activeIndex ? "label-option active" : "label-option"}
              data-index={index}
              onMouseEnter={() => setActive(index)}
            >
              <button
                type="button"
                className="label-option-main"
                onClick={() => void choose(option)}
              >
                <PlusIcon />
                <span className="label-option-name">
                  {format("createLabel", { name: option.name })}
                </span>
                <span className="label-dot" style={labelStyle(nextColor)} />
              </button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

interface LabelEditorProps {
  label: Label;
  actions: LabelEditActions;
  onDone: () => void;
}

/** Renames, recolors or deletes one label, inside the picker. */
export function LabelEditor({ label, actions, onDone }: LabelEditorProps) {
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const [saving, setSaving] = useState(false);
  const canSave = name.trim().length > 0 && !saving;

  const save = async () => {
    if (!canSave) return;
    if (name.trim() === label.name && color === label.color) {
      onDone();
      return;
    }
    setSaving(true);
    const saved = await actions.onUpdate(label.id, name.trim(), color);
    setSaving(false);
    if (saved) onDone();
  };

  const remove = async () => {
    if (await actions.onDelete(label)) onDone();
  };

  return (
    <div
      className="label-editor"
      role="dialog"
      aria-label={t("editLabel")}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }
      }}
    >
      <div className="label-editor-header">
        <button
          type="button"
          className="toolbar-button"
          onClick={onDone}
          aria-label={t("back")}
          title={t("back")}
        >
          <ArrowLeftIcon />
        </button>
        <h3>{t("editLabel")}</h3>
      </div>
      <label className="field">
        <span className="field-label">{t("labelNameLabel")}</span>
        <input
          className="input"
          value={name}
          maxLength={MAX_LABEL_LENGTH}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
          }}
          autoFocus
        />
      </label>
      <div className="field">
        <span className="field-label" id={`label-color-${label.id}`}>
          {t("labelColorLabel")}
        </span>
        <div
          className="color-swatches"
          role="radiogroup"
          aria-labelledby={`label-color-${label.id}`}
        >
          {Object.entries(WORKSPACE_COLORS).map(([key, value]) => {
            const colorName = t(`color_${key}` as MessageKey);
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={key === color}
                aria-label={colorName}
                title={colorName}
                className="color-swatch"
                style={{ background: value }}
                onClick={() => setColor(key)}
              >
                {key === color && <CheckIcon />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="label-editor-actions">
        <button type="button" className="button danger" onClick={() => void remove()}>
          <TrashIcon />
          {t("deleteLabel")}
        </button>
        <button
          type="button"
          className="button primary"
          onClick={() => void save()}
          disabled={!canSave}
        >
          <CheckIcon />
          {t("save")}
        </button>
      </div>
    </div>
  );
}
