import type { ImportResult } from "../api/imports";
import { format, t, type MessageKey } from "../i18n";
import { AlertIcon, CheckIcon, FileTextIcon, ImageIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";

interface ImportSummaryDialogProps {
  result: ImportResult;
  onClose: () => void;
}

function counted(count: number, one: MessageKey, many: MessageKey) {
  return count === 1 ? t(one) : format(many, { count: String(count) });
}

/**
 * What an import of a folder, a Notion export or an Obsidian vault brought:
 * pages, attachments, and the links that led to files it did not have.
 */
export function ImportSummaryDialog({ result, onClose }: ImportSummaryDialogProps) {
  const more = result.missingCount - result.missing.length;
  return (
    <Dialog
      title={t("importSummaryTitle")}
      icon={<CheckIcon />}
      className="import-summary"
      onClose={onClose}
      footer={
        <button type="button" className="button primary" onClick={onClose}>
          {t("dismiss")}
        </button>
      }
    >
      <div className="setting-rows import-summary-counts">
        <div className="setting-row">
          <span className="icon-tile">
            <FileTextIcon />
          </span>
          <div className="setting-row-title">
            {counted(result.count, "importDoneOne", "importDoneMany")}
          </div>
        </div>
        {result.attachments > 0 && (
          <div className="setting-row">
            <span className="icon-tile">
              <ImageIcon />
            </span>
            <div className="setting-row-title">
              {counted(result.attachments, "importSummaryAttachmentsOne", "importSummaryAttachmentsMany")}
            </div>
          </div>
        )}
        {result.missingCount > 0 && (
          <div className="setting-row">
            <span className="icon-tile import-summary-warning">
              <AlertIcon />
            </span>
            <div className="setting-row-text">
              <div className="setting-row-title">
                {counted(result.missingCount, "importSummaryMissingOne", "importSummaryMissingMany")}
              </div>
              <div className="settings-description">{t("importSummaryMissingDescription")}</div>
            </div>
          </div>
        )}
      </div>
      {result.missing.length > 0 && (
        <ul className="import-summary-missing">
          {result.missing.map((item, index) => (
            <li key={index}>
              <span className="import-summary-page">{item.page}</span>
              <span className="import-summary-target" title={item.target}>
                {item.target}
              </span>
            </li>
          ))}
          {more > 0 && (
            <li className="settings-description">
              {format("importSummaryMissingMore", { count: String(more) })}
            </li>
          )}
        </ul>
      )}
    </Dialog>
  );
}
