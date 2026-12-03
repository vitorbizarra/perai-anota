import { useEffect, useRef, useState, type FormEvent } from "react";

import { WORKSPACE_COLORS, workspaceColorKey, type Workspace } from "../api/workspaces";
import { loadCustomTheme } from "../customTheme";
import {
  customPreviewStyle,
  MODE_OPTIONS,
  PALETTE_OPTIONS,
  themeName,
  ThemeSwatch,
} from "../settings/themeOptions";
import { loadThemePreference, type ThemePreference } from "../theme";
import { EmojiPicker } from "../editor/EmojiPicker";
import { t } from "../i18n";
import { Dialog } from "../ui/Dialog";
import { IconContent } from "../ui/IconContent";
import {
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  InitialsIcon,
  PencilIcon,
  PlusIcon,
  SmileIcon,
  StarIcon,
  TrashIcon,
} from "./icons";

export function workspaceLabel(workspace: Pick<Workspace, "name"> | undefined): string {
  return workspace?.name || t("defaultWorkspaceName");
}

/** Up to two initials: the first letters of the first two words of the name. */
export function workspaceInitials(workspace: Pick<Workspace, "name"> | undefined): string {
  const words = workspaceLabel(workspace).trim().split(/\s+/);
  const initials = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("");
  return initials.toUpperCase() || "?";
}

/** What a workspace looks like, possibly with unsaved edits. */
type Appearance = Pick<Workspace, "id" | "name" | "icon" | "color">;

/** The workspace's emoji or image, or its initials on its background color. */
export function WorkspaceAvatar({
  workspace,
  size = "small",
}: {
  workspace: Appearance | undefined;
  size?: "small" | "large";
}) {
  const className = `workspace-avatar${size === "large" ? " workspace-avatar-large" : ""}`;
  if (workspace?.icon) {
    return (
      <span className={`${className} has-icon`} aria-hidden="true">
        <IconContent icon={workspace.icon} />
      </span>
    );
  }
  const initials = workspaceInitials(workspace);
  return (
    <span
      className={className}
      style={{ background: WORKSPACE_COLORS[workspaceColorKey(workspace)] }}
      data-letters={Array.from(initials).length}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

/** Fields edited in the workspace dialog. */
export type WorkspaceFields = Pick<Workspace, "name" | "icon" | "color" | "theme">;

interface WorkspaceSwitcherProps {
  workspaces: readonly Workspace[];
  currentId: number | null;
  onSwitch: (id: number) => void;
  onCreate: (fields: WorkspaceFields) => void;
  onUpdate: (id: number, fields: WorkspaceFields) => void;
  onDelete: (id: number) => void;
  onToggleFavorite: (id: number, favorite: boolean) => void;
}

type Editing = { kind: "create" } | { kind: "edit"; workspace: Workspace };

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  const { workspaces, currentId, onSwitch, onCreate, onUpdate, onDelete, onToggleFavorite } = props;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = workspaces.find((w) => w.id === currentId);
  const favorites = workspaces.filter((w) => w.favorite);
  const others = workspaces.filter((w) => !w.favorite);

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

  const startEditing = (next: Editing) => {
    setOpen(false);
    setEditing(next);
  };

  return (
    <div className="workspace-switcher" ref={rootRef} data-tour="workspaces">
      <button
        type="button"
        className="workspace-button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("switchWorkspace")}
        onClick={() => setOpen((value) => !value)}
      >
        <WorkspaceAvatar workspace={current} />
        <span className="workspace-name">{workspaceLabel(current)}</span>
        <span className="workspace-chevron">
          <ChevronIcon expanded={open} />
        </span>
      </button>

      {open && (
        <div className="menu workspace-menu" role="menu">
          <ul>
            {favorites.length > 0 && (
              <>
                <li role="presentation" className="menu-label">
                  {t("favoriteWorkspaces")}
                </li>
                {favorites.map((workspace) => (
                  <WorkspaceItem
                    key={workspace.id}
                    workspace={workspace}
                    current={workspace.id === currentId}
                    onSwitch={() => {
                      setOpen(false);
                      onSwitch(workspace.id);
                    }}
                    onToggleFavorite={() => onToggleFavorite(workspace.id, false)}
                  />
                ))}
              </>
            )}
            {others.length > 0 && (
              <>
                <li role="presentation" className="menu-label">
                  {t("workspaces")}
                </li>
                {others.map((workspace) => (
                  <WorkspaceItem
                    key={workspace.id}
                    workspace={workspace}
                    current={workspace.id === currentId}
                    onSwitch={() => {
                      setOpen(false);
                      onSwitch(workspace.id);
                    }}
                    onToggleFavorite={() => onToggleFavorite(workspace.id, true)}
                  />
                ))}
              </>
            )}
            <li role="separator" className="menu-separator" />
            <li role="none">
              <button type="button" role="menuitem" onClick={() => startEditing({ kind: "create" })}>
                <PlusIcon />
                {t("newWorkspace")}
              </button>
            </li>
            {current && (
              <>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => startEditing({ kind: "edit", workspace: current })}
                  >
                    <PencilIcon />
                    {t("editWorkspace")}
                  </button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item-danger"
                    disabled={workspaces.length <= 1}
                    title={workspaces.length <= 1 ? t("errorLastWorkspace") : undefined}
                    onClick={() => {
                      setOpen(false);
                      onDelete(current.id);
                    }}
                  >
                    <TrashIcon />
                    {t("deleteWorkspace")}
                  </button>
                </li>
              </>
            )}
          </ul>
        </div>
      )}

      {editing && (
        <WorkspaceDialog
          editing={editing}
          // A new workspace gets the next id; preview it with that default color.
          nextId={Math.max(0, ...workspaces.map((w) => w.id)) + 1}
          onCancel={() => setEditing(null)}
          onSubmit={(fields) => {
            if (editing.kind === "create") onCreate(fields);
            else onUpdate(editing.workspace.id, fields);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * A workspace in the menu: switches to it, with a star at the right that adds
 * it to or removes it from the favorites without closing the menu.
 */
function WorkspaceItem(props: {
  workspace: Workspace;
  current: boolean;
  onSwitch: () => void;
  onToggleFavorite: () => void;
}) {
  const { workspace, current } = props;
  const label = t(workspace.favorite ? "removeWorkspaceFavorite" : "addWorkspaceFavorite");
  return (
    <li role="none" className="workspace-menu-item">
      <button type="button" role="menuitemradio" aria-checked={current} onClick={props.onSwitch}>
        <WorkspaceAvatar workspace={workspace} />
        <span className="menu-item-text">{workspaceLabel(workspace)}</span>
        {current && (
          <span className="menu-item-check">
            <CheckIcon />
          </span>
        )}
      </button>
      <button
        type="button"
        className={workspace.favorite ? "workspace-favorite active" : "workspace-favorite"}
        aria-pressed={workspace.favorite}
        aria-label={`${label}: ${workspaceLabel(workspace)}`}
        title={label}
        onClick={props.onToggleFavorite}
      >
        <StarIcon filled={workspace.favorite} />
      </button>
    </li>
  );
}

interface WorkspaceDialogProps {
  editing: Editing;
  nextId: number;
  onCancel: () => void;
  onSubmit: (fields: WorkspaceFields) => void;
}

/**
 * The workspace's theme: the app's (the first tile, showing the theme set in
 * Settings) or one of its own, as a grid of small window pictures like the
 * color swatches. The chosen theme's name shows next to the label.
 */
function WorkspaceThemeField(props: {
  value: ThemePreference | null;
  onChange: (theme: ThemePreference | null) => void;
}) {
  const { value, onChange } = props;
  const appTheme = loadThemePreference();
  const custom = customPreviewStyle(loadCustomTheme());
  const options: { value: ThemePreference | null; tile: ThemePreference; label: string }[] = [
    { value: null, tile: appTheme, label: t("workspaceThemeApp") },
    ...[...MODE_OPTIONS, ...PALETTE_OPTIONS].map((o) => ({ value: o.value, tile: o.value, label: t(o.label) })),
    { value: "custom", tile: "custom", label: t("themeCustom") },
  ];
  const label = value === null ? `${t("workspaceThemeApp")} (${themeName(appTheme)})` : themeName(value);
  return (
    <div className="field workspace-theme-field">
      <span className="field-label" id="workspace-theme-label">
        {t("workspaceThemeLabel")}
        <span className="field-label-value">{label}</span>
      </span>
      <div className="theme-swatches" role="radiogroup" aria-labelledby="workspace-theme-label">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value ?? "app"}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={option.label}
              title={option.label}
              className={`theme-swatch${selected ? " selected" : ""}${option.value === null ? " app-theme" : ""}`}
              onClick={() => onChange(option.value)}
            >
              <ThemeSwatch theme={option.tile} style={option.tile === "custom" ? custom : undefined} />
            </button>
          );
        })}
      </div>
      <span className="settings-description">{t("workspaceThemeDescription")}</span>
    </div>
  );
}

/** Creates a workspace or edits its name, icon, initials color and theme. */
function WorkspaceDialog({ editing, nextId, onCancel, onSubmit }: WorkspaceDialogProps) {
  const creating = editing.kind === "create";
  const initial = creating ? null : editing.workspace;
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState(initial?.icon ?? null);
  const [color, setColor] = useState(initial?.color ?? null);
  const [theme, setTheme] = useState<ThemePreference | null>(initial?.theme ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const trimmed = name.trim();
  const id = initial?.id ?? nextId;
  const preview: Appearance = { id, name: trimmed, icon, color };
  const shownColor = workspaceColorKey({ id, color });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (creating && !trimmed) return;
    onSubmit({ name: trimmed, icon, color, theme });
  };

  return (
    <Dialog
      title={creating ? t("newWorkspace") : t("editWorkspace")}
      description={creating ? t("newWorkspaceDescription") : undefined}
      icon={creating ? <PlusIcon /> : <PencilIcon />}
      // Escape closes the emoji picker first, then the dialog.
      onClose={() => (pickerOpen ? setPickerOpen(false) : onCancel())}
    >
      <form className="dialog-form" onSubmit={handleSubmit}>
        <label className="field workspace-name-field">
          <span className="field-label">{t("workspaceNameLabel")}</span>
          <input
            className="input"
            value={name}
            autoFocus
            placeholder={t("workspaceNamePlaceholder")}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="field">
          <span className="field-label">{t("workspaceIconLabel")}</span>
          <div className="workspace-appearance">
            <button
              type="button"
              className="workspace-avatar-button"
              onClick={() => setPickerOpen(true)}
              aria-label={t("chooseIcon")}
              title={t("chooseIcon")}
            >
              <WorkspaceAvatar workspace={preview} size="large" />
            </button>
            <div className="workspace-appearance-actions">
              <button type="button" className="button" onClick={() => setPickerOpen(true)}>
                <SmileIcon />
                {icon ? t("changeIcon") : t("chooseIcon")}
              </button>
              {icon && (
                <button type="button" className="button" onClick={() => setIcon(null)}>
                  <InitialsIcon />
                  {t("useInitials")}
                </button>
              )}
            </div>
            {pickerOpen && (
              <div className="workspace-emoji-picker">
                <EmojiPicker
                  onSelect={(chosen) => {
                    setIcon(chosen);
                    setPickerOpen(false);
                  }}
                  onRemove={icon ? () => setIcon(null) : undefined}
                  onClose={() => setPickerOpen(false)}
                />
              </div>
            )}
          </div>
        </div>

        {!icon && (
          <div className="field workspace-color-field">
            <span className="field-label" id="workspace-color-label">
              {t("workspaceColorLabel")}
            </span>
            <div className="color-swatches" role="radiogroup" aria-labelledby="workspace-color-label">
              {Object.entries(WORKSPACE_COLORS).map(([key, value]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={key === shownColor}
                  aria-label={t(`color_${key}` as Parameters<typeof t>[0])}
                  title={t(`color_${key}` as Parameters<typeof t>[0])}
                  className="color-swatch"
                  style={{ background: value }}
                  onClick={() => setColor(key)}
                >
                  {key === shownColor && <CheckIcon />}
                </button>
              ))}
            </div>
          </div>
        )}

        <WorkspaceThemeField value={theme} onChange={setTheme} />

        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="button" onClick={onCancel}>
            <CloseIcon />
            {t("cancel")}
          </button>
          <button type="submit" className="button primary" disabled={creating && !trimmed}>
            {creating ? <PlusIcon /> : <CheckIcon />}
            {creating ? t("create") : t("save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
