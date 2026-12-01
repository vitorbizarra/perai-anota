import { format, t } from "../i18n";
import { PlusIcon, SearchIcon } from "../sidebar/icons";
import { PAGE_TEMPLATES, type PageTemplate } from "../templates/pageTemplates";
import { TemplatePreview } from "../templates/TemplatePreview";
import { SettingRow } from "../ui/SettingRow";

interface EmptyStateProps {
  workspaceName: string;
  searchShortcut: string;
  onCreatePage: () => void;
  onSearch: () => void;
  onUseTemplate: (template: PageTemplate) => void;
}

/** Shown in the editor area when no page is open. */
export function EmptyState(props: EmptyStateProps) {
  const { workspaceName, searchShortcut, onCreatePage, onSearch, onUseTemplate } = props;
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

        <h3 className="templates-title">{t("templatesTitle")}</h3>
        <div className="template-grid">
          {PAGE_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className="template-card"
              onClick={() => onUseTemplate(template)}
            >
              <TemplatePreview template={template} />
              <span className="template-text">
                <span className="template-name">{t(template.label)}</span>
                <span className="settings-description">{t(template.description)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
