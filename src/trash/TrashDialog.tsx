import { useCallback, useEffect, useMemo, useState } from "react";

import { deleteFromTrash, emptyTrash, listTrash, type TrashedPage } from "../api/trash";
import { format, locale, t } from "../i18n";
import { CloseIcon, RestoreIcon, SearchIcon, TrashIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import { useConfirm } from "../ui/confirm";

function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat(locale(), { dateStyle: "short", timeStyle: "short" }).format(
    timestamp,
  );
}

interface TrashDialogProps {
  workspaceId: number;
  workspaceName: string;
  /** Restores a page; resolves once the tree has been updated. */
  onRestore: (id: number) => Promise<void>;
  onError: (error: unknown) => void;
  onClose: () => void;
}

export function TrashDialog({ workspaceId, workspaceName, onRestore, onError, onClose }: TrashDialogProps) {
  const confirm = useConfirm();
  const [entries, setEntries] = useState<TrashedPage[] | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    listTrash(workspaceId).then(setEntries).catch(onError);
  }, [workspaceId, onError]);

  useEffect(reload, [reload]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const visible = useMemo(() => {
    const query = filter.trim().toLocaleLowerCase(locale());
    if (!entries || !query) return entries ?? [];
    return entries.filter((entry) =>
      (entry.title || t("untitledPage")).toLocaleLowerCase(locale()).includes(query),
    );
  }, [entries, filter]);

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

  const handleEmpty = async () => {
    const confirmed = await confirm({
      title: t("emptyTrashTitle"),
      description: format("emptyTrashDescription", { workspace: workspaceName }),
      confirmLabel: t("emptyTrashAction"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (confirmed) await run(() => emptyTrash(workspaceId));
  };

  const count = entries?.length ?? 0;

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

          {entries && count === 0 && (
            <div className="trash-empty">
              <span className="icon-tile">
                <TrashIcon />
              </span>
              <div className="setting-row-title">{t("trashEmpty")}</div>
              <p className="settings-description">{t("trashEmptyHint")}</p>
            </div>
          )}

          {count > 0 && visible.length === 0 && (
            <p className="settings-description trash-no-match">{t("trashNoMatch")}</p>
          )}

          {visible.length > 0 && (
            <div className="setting-rows">
              {visible.map((entry) => (
                <div key={entry.id} className="setting-row">
                  <span className="icon-tile">
                    <PageGlyph icon={entry.icon} />
                  </span>
                  <div className="setting-row-text">
                    <div className="setting-row-title trash-entry-title">
                      {entry.title || t("untitledPage")}
                    </div>
                    <div className="settings-description">
                      {format("trashedAt", { date: formatDate(entry.deletedAt) })}
                      {entry.parentTitle !== null &&
                        ` · ${format("trashedFrom", { parent: entry.parentTitle || t("untitledPage") })}`}
                    </div>
                  </div>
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
            {count === 1 ? t("trashCountOne") : format("trashCount", { count: String(count) })}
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
