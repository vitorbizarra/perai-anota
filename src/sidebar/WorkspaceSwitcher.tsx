import { useEffect, useRef, useState, type FormEvent } from "react";

import type { Workspace } from "../api/workspaces";
import { t } from "../i18n";
import { ChevronIcon } from "./icons";

export function workspaceLabel(workspace: Workspace | undefined): string {
  return workspace?.name || t("defaultWorkspaceName");
}

interface WorkspaceSwitcherProps {
  workspaces: readonly Workspace[];
  currentId: number | null;
  onSwitch: (id: number) => void;
  onCreate: (name: string) => void;
  onRename: (id: number, name: string) => void;
  onDelete: (id: number) => void;
}

type Mode = { kind: "list" } | { kind: "create" } | { kind: "rename"; id: number };

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  const { workspaces, currentId, onSwitch, onCreate, onRename, onDelete } = props;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [name, setName] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const current = workspaces.find((w) => w.id === currentId);

  const close = () => {
    setOpen(false);
    setMode({ kind: "list" });
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const startEditing = (next: Mode, initialName: string) => {
    setName(initialName);
    setMode(next);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (mode.kind === "create" && trimmed) onCreate(trimmed);
    if (mode.kind === "rename") onRename(mode.id, trimmed);
    close();
  };

  return (
    <div className="workspace-switcher" ref={rootRef}>
      <button
        type="button"
        className="workspace-button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("switchWorkspace")}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="workspace-name">{workspaceLabel(current)}</span>
        <span className="workspace-chevron">
          <ChevronIcon expanded={open} />
        </span>
      </button>

      {open && (
        <div className="menu workspace-menu" role="menu">
          {mode.kind === "list" ? (
            <ul>
              {workspaces.map((workspace) => (
                <li key={workspace.id} role="none">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={workspace.id === currentId}
                    onClick={() => {
                      close();
                      onSwitch(workspace.id);
                    }}
                  >
                    <span className="menu-check">{workspace.id === currentId ? "✓" : ""}</span>
                    {workspaceLabel(workspace)}
                  </button>
                </li>
              ))}
              <li role="separator" className="menu-separator" />
              <li role="none">
                <button type="button" role="menuitem" onClick={() => startEditing({ kind: "create" }, "")}>
                  {t("newWorkspace")}
                </button>
              </li>
              {current && (
                <>
                  <li role="none">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => startEditing({ kind: "rename", id: current.id }, current.name)}
                    >
                      {t("renameWorkspace")}
                    </button>
                  </li>
                  <li role="none">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={workspaces.length <= 1}
                      title={workspaces.length <= 1 ? t("errorLastWorkspace") : undefined}
                      onClick={() => {
                        close();
                        onDelete(current.id);
                      }}
                    >
                      {t("deleteWorkspace")}
                    </button>
                  </li>
                </>
              )}
            </ul>
          ) : (
            <form className="workspace-form" onSubmit={handleSubmit}>
              <input
                value={name}
                autoFocus
                placeholder={t("workspaceNamePlaceholder")}
                aria-label={t("workspaceNamePlaceholder")}
                onChange={(event) => setName(event.target.value)}
              />
              <div className="workspace-form-actions">
                <button type="button" className="link-button" onClick={() => setMode({ kind: "list" })}>
                  {t("cancel")}
                </button>
                <button type="submit" disabled={mode.kind === "create" && !name.trim()}>
                  {mode.kind === "create" ? t("create") : t("save")}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
