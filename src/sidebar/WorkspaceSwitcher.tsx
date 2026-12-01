import { useEffect, useRef, useState, type FormEvent } from "react";

import type { Workspace } from "../api/workspaces";
import { t } from "../i18n";
import { Dialog } from "../ui/Dialog";
import { CheckIcon, ChevronIcon, PencilIcon, PlusIcon, TrashIcon } from "./icons";

export function workspaceLabel(workspace: Workspace | undefined): string {
  return workspace?.name || t("defaultWorkspaceName");
}

const AVATAR_COLORS = ["#2f80ed", "#9b51e0", "#27ae60", "#f2994a", "#eb5757", "#2d9cdb", "#bb6bd9"];

/** A colored tile with the first letter of the workspace name. */
export function WorkspaceAvatar({ workspace }: { workspace: Workspace | undefined }) {
  const initial = Array.from(workspaceLabel(workspace))[0]?.toUpperCase() ?? "?";
  const color = AVATAR_COLORS[(workspace?.id ?? 0) % AVATAR_COLORS.length];
  return (
    <span className="workspace-avatar" style={{ background: color }} aria-hidden="true">
      {initial}
    </span>
  );
}

interface WorkspaceSwitcherProps {
  workspaces: readonly Workspace[];
  currentId: number | null;
  onSwitch: (id: number) => void;
  onCreate: (name: string) => void;
  onRename: (id: number, name: string) => void;
  onDelete: (id: number) => void;
}

type Editing = { kind: "create" } | { kind: "rename"; id: number; name: string };

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  const { workspaces, currentId, onSwitch, onCreate, onRename, onDelete } = props;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = workspaces.find((w) => w.id === currentId);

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
    <div className="workspace-switcher" ref={rootRef}>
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
          <div className="menu-label">{t("workspaces")}</div>
          <ul>
            {workspaces.map((workspace) => (
              <li key={workspace.id} role="none">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={workspace.id === currentId}
                  onClick={() => {
                    setOpen(false);
                    onSwitch(workspace.id);
                  }}
                >
                  <WorkspaceAvatar workspace={workspace} />
                  <span className="menu-item-text">{workspaceLabel(workspace)}</span>
                  {workspace.id === currentId && (
                    <span className="menu-item-check">
                      <CheckIcon />
                    </span>
                  )}
                </button>
              </li>
            ))}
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
                    onClick={() => startEditing({ kind: "rename", id: current.id, name: current.name })}
                  >
                    <PencilIcon />
                    {t("renameWorkspace")}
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
        <WorkspaceNameDialog
          editing={editing}
          onCancel={() => setEditing(null)}
          onSubmit={(name) => {
            if (editing.kind === "create") onCreate(name);
            else onRename(editing.id, name);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

interface WorkspaceNameDialogProps {
  editing: Editing;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}

function WorkspaceNameDialog({ editing, onCancel, onSubmit }: WorkspaceNameDialogProps) {
  const creating = editing.kind === "create";
  const [name, setName] = useState(creating ? "" : editing.name);
  const trimmed = name.trim();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (creating && !trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <Dialog
      title={creating ? t("newWorkspace") : t("renameWorkspace")}
      description={creating ? t("newWorkspaceDescription") : undefined}
      icon={creating ? <PlusIcon /> : <PencilIcon />}
      onClose={onCancel}
    >
      <form className="dialog-form" onSubmit={handleSubmit}>
        <label className="field">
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
        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="button primary" disabled={creating && !trimmed}>
            {creating ? t("create") : t("save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
