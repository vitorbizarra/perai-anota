import { useCallback, useEffect, useMemo, useState } from "react";

import { deleteFromTrash, emptyTrash, listTrash, type TrashedPage } from "../api/trash";
import { listTrashedWorkspaces, type TrashedWorkspace } from "../api/workspaces";
import { formatTrashDate, useDateFormats } from "../dateFormats";
import { format, locale, t } from "../i18n";
import { CloseIcon, LockIcon, RestoreIcon, SearchIcon, TrashIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import { WorkspaceAvatar, workspaceLabel } from "../sidebar/WorkspaceAvatar";
import { useConfirm } from "../ui/confirm";

interface TrashDialogProps {
  workspaceId: number;
  workspaceName: string;
  /** Restores a page; resolves once the tree has been updated. */
  onRestore: (id: number) => Promise<void>;
  /** Restores a workspace; resolves once the list of workspaces has been updated. */
  onRestoreWorkspace: (id: number) => Promise<void>;
  /** Permanently deletes a workspace of the trash. */
  onDeleteWorkspace: (id: number) => Promise<void>;
  /** Opens a page of the trash to read it before restoring or deleting it. */
  onOpen: (id: number) => void;
  onError: (error: unknown) => void;
  onClose: () => void;
}

/**
 * The trash: the deleted workspaces, and the deleted pages of the open one.
 */
export function TrashDialog(props: TrashDialogProps) {
  const { workspaceId, workspaceName, onRestore, onRestoreWorkspace, onDeleteWorkspace, onOpen, onError, onClose } =
    props;
  const confirm = useConfirm();
  // Re-render the dates below when their format changes.
  useDateFormats();
  const [entries, setEntries] = useState<TrashedPage[] | null>(null);
  const [workspaces, setWorkspaces] = useState<TrashedWorkspace[] | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    listTrash(workspaceId).then(setEntries).catch(onError);
    listTrashedWorkspaces().then(setWorkspaces).catch(onError);
  }, [workspaceId, onError]);

  useEffect(reload, [reload]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const { visible, visibleWorkspaces } = useMemo(() => {
    const query = filter.trim().toLocaleLowerCase(locale());
    const matches = (name: string) => name.toLocaleLowerCase(locale()).includes(query);
    return {
      visible: (entries ?? []).filter((entry) => matches(entry.title || t("untitledPage"))),
      visibleWorkspaces: (workspaces ?? []).filter((workspace) => matches(workspaceLabel(workspace))),
    };
  }, [entries, workspaces, filter]);

  /** Runs one action at a time and refreshes the list afterwards. */
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
      reload();
    }
  };

  const handleDelete = async (entry: TrashedPage) => {
    const confirmed = await confirm({
      title: t("deleteForeverTitle"),
      description: format("deleteForeverDescription", { title: entry.title || t("untitledPage") }),
      confirmLabel: t("delete"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (confirmed) await run(() => deleteFromTrash(entry.id));
  };

  const handleDeleteWorkspace = async (workspace: TrashedWorkspace) => {
    const confirmed = await confirm({
      title: t("deleteForeverTitle"),
      description: format("deleteWorkspaceForeverDescription", { name: workspaceLabel(workspace) }),
      confirmLabel: t("delete"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (confirmed) await run(() => onDeleteWorkspace(workspace.id));
  };

  const handleEmpty = async () => {
    // Only what is listed here, and named in the question, is erased.
    const trashed = workspaces ?? [];
    const confirmed = await confirm({
      title: t("emptyTrashTitle"),
      description:
        trashed.length === 0
          ? format("emptyTrashDescription", { workspace: workspaceName })
          : format("emptyTrashWithWorkspacesDescription", {
              workspace: workspaceName,
              names: trashed.map((workspace) => `“${workspaceLabel(workspace)}”`).join(", "),
            }),
      confirmLabel: t("emptyTrashAction"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (!confirmed) return;
    await run(async () => {
      await emptyTrash(workspaceId);
      for (const workspace of trashed) await onDeleteWorkspace(workspace.id);
    });
  };

  const pageCount = entries?.length ?? 0;
  const workspaceCount = workspaces?.length ?? 0;
  const count = pageCount + workspaceCount;
  const pagesLabel = (n: number) => (n === 1 ? t("trashCountOne") : format("trashCount", { count: String(n) }));
  const workspacesLabel =
    workspaceCount === 1 ? t("trashWorkspaceCountOne") : format("trashWorkspaceCount", { count: String(workspaceCount) });

  return (
    <div className="modal-backdrop centered" onMouseDown={onClose}>
      <div
        className="trash-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("trash")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="settings-header">
          <div className="trash-title">
            <span className="icon-tile">
              <TrashIcon />
            </span>
            <div>
              <h2>{t("trash")}</h2>
              <p className="settings-description">
                {format("trashDescription", { workspace: workspaceName })}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t("dismiss")}
            title={t("dismiss")}
          >
            <CloseIcon />
          </button>
        </header>

        <div className="trash-content">
          {count > 0 && (
            <label className="trash-filter">
              <SearchIcon />
              <input
                className="input"
                value={filter}
                placeholder={t("trashFilterPlaceholder")}
                aria-label={t("trashFilterPlaceholder")}
                onChange={(event) => setFilter(event.target.value)}
              />
            </label>
          )}

          {entries && workspaces && count === 0 && (
            <div className="trash-empty">
              <span className="icon-tile">
                <TrashIcon />
              </span>
              <div className="setting-row-title">{t("trashEmpty")}</div>
              <p className="settings-description">{t("trashEmptyHint")}</p>
            </div>
          )}

          {count > 0 && visible.length + visibleWorkspaces.length === 0 && (
            <p className="settings-description trash-no-match">{t("trashNoMatch")}</p>
          )}

          {visibleWorkspaces.length > 0 && (
            <>
              <h3 className="trash-section-title">{t("workspaces")}</h3>
              <div className="setting-rows">
                {visibleWorkspaces.map((workspace) => (
                  <div key={workspace.id} className="setting-row">
                    <span className="icon-tile">
                      <WorkspaceAvatar workspace={workspace} />
                    </span>
                    <div className="setting-row-text trash-workspace-text">
                      <span className="setting-row-title trash-entry-title">
                        {workspaceLabel(workspace)}
                        {workspace.private && (
                          <span className="tree-lock" title={t("privateWorkspace")}>
                            <LockIcon />
                          </span>
                        )}
                      </span>
                      <span className="settings-description">
                        {format("workspaceTrashedAt", { date: formatTrashDate(new Date(workspace.deletedAt)) })}
                        {` · ${pagesLabel(workspace.pageCount)}`}
                      </span>
                    </div>
                    <div className="setting-row-action trash-actions">
                      <button
                        type="button"
                        className="button"
                        disabled={busy}
                        onClick={() => void run(() => onRestoreWorkspace(workspace.id))}
                      >
                        <RestoreIcon />
                        {t("restore")}
                      </button>
                      <button
                        type="button"
                        className="icon-button danger"
                        disabled={busy}
                        onClick={() => void handleDeleteWorkspace(workspace)}
                        aria-label={t("deleteForever")}
                        title={t("deleteForever")}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {visible.length > 0 && workspaceCount > 0 && (
            <h3 className="trash-section-title">{format("trashPagesOf", { workspace: workspaceName })}</h3>
          )}

          {visible.length > 0 && (
            <div className="setting-rows">
              {visible.map((entry) => (
                <div key={entry.id} className="setting-row">
                  <button
                    type="button"
                    className="trash-entry-open"
                    onClick={() => onOpen(entry.id)}
                    title={t("trashOpenPage")}
                  >
                    <span className="icon-tile">
                      <PageGlyph icon={entry.icon} />
                    </span>
                    <span className="setting-row-text">
                      <span className="setting-row-title trash-entry-title">
                        {entry.title || t("untitledPage")}
                      </span>
                      <span className="settings-description">
                        {format("trashedAt", { date: formatTrashDate(new Date(entry.deletedAt)) })}
                        {entry.parentTitle !== null &&
                          ` · ${format("trashedFrom", { parent: entry.parentTitle || t("untitledPage") })}`}
                      </span>
                    </span>
                  </button>
                  <div className="setting-row-action trash-actions">
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => void run(() => onRestore(entry.id))}
                    >
                      <RestoreIcon />
                      {t("restore")}
                    </button>
                    <button
                      type="button"
                      className="icon-button danger"
                      disabled={busy}
                      onClick={() => void handleDelete(entry)}
                      aria-label={t("deleteForever")}
                      title={t("deleteForever")}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="trash-footer">
          <span className="settings-description">
            {pagesLabel(pageCount)}
            {workspaceCount > 0 && ` · ${workspacesLabel}`}
          </span>
          <button
            type="button"
            className="button danger"
            disabled={busy || count === 0}
            onClick={() => void handleEmpty()}
          >
            <TrashIcon />
            {t("emptyTrash")}
          </button>
        </footer>
      </div>
    </div>
  );
}
