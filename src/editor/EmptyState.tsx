import { format, t } from "../i18n";
import { PlusIcon, SearchIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";

interface EmptyStateProps {
  workspaceName: string;
  searchShortcut: string;
  onCreatePage: () => void;
  onSearch: () => void;
}

/** Shown in the editor area when no page is open. */
export function EmptyState({ workspaceName, searchShortcut, onCreatePage, onSearch }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div className="empty-card">
        <div className="about-name">{t("appName")}</div>
        <p className="settings-description">{t("noPageSelected")}</p>
        <div className="setting-rows">
          <SettingRow
            icon={<PlusIcon />}
            title={t("newPage")}
            description={format("emptyNewPageDescription", { workspace: workspaceName })}
            action={
              <button type="button" className="button primary" onClick={onCreatePage}>
                <PlusIcon />
                {t("create")}
              </button>
            }
          />
          <SettingRow
            icon={<SearchIcon />}
            title={t("searchTitle")}
            description={t("emptySearchDescription")}
            action={
              <button type="button" className="button" onClick={onSearch}>
                <SearchIcon />
                <kbd>{searchShortcut}</kbd>
              </button>
            }
          />
        </div>
      </div>
    </div>
  );
}
