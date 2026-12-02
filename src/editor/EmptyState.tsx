import type { PageSummary } from "../api/pages";
import { format, locale, t, type MessageKey } from "../i18n";
import { setTemplatesHidden, useTemplatesHidden } from "../homePreferences";
import { ClockIcon, CloseIcon, PlusIcon, SearchIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import { PAGE_TEMPLATES, type PageTemplate } from "../templates/pageTemplates";
import { TemplatePreview } from "../templates/TemplatePreview";

/** A recently opened page, with when it was opened. */
export interface RecentPage {
  page: PageSummary;
  at: number;
}

interface EmptyStateProps {
  workspaceName: string;
  searchShortcut: string;
  /** Up to three pages, most recently opened first. */
  recent: RecentPage[];
  onCreatePage: () => void;
  onSearch: () => void;
  onOpenPage: (id: number) => void;
  onUseTemplate: (template: PageTemplate) => void;
  /** Called after the user hides the templates section, to say how to bring it back. */
  onTemplatesHidden: () => void;
}

function greetingKey(): MessageKey {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "greetingMorning";
  if (hour >= 12 && hour < 18) return "greetingAfternoon";
  return "greetingEvening";
}

/** "5 minutes ago", "yesterday"... in the UI language. */
function timeAgo(at: number): string {
  const seconds = Math.round((at - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const formatter = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit);
  }
  return t("justNow");
}

/** Shown in the editor area when no page is open: the start screen. */
export function EmptyState(props: EmptyStateProps) {
  const { workspaceName, searchShortcut, recent, onCreatePage, onSearch, onOpenPage, onUseTemplate } =
    props;
  const { onTemplatesHidden } = props;
  const templatesHidden = useTemplatesHidden();
  return (
    <div className="empty-state">
      <div className="home">
        <header className="home-header">
          <h1 className="home-greeting">{t(greetingKey())}</h1>
          <p className="settings-description">{format("homeWorkspace", { workspace: workspaceName })}</p>
          <div className="home-actions">
            <button type="button" className="button primary" onClick={onCreatePage}>
              <PlusIcon />
              {t("newPage")}
            </button>
            <button type="button" className="button" onClick={onSearch}>
              <SearchIcon />
              {t("search")}
              <kbd>{searchShortcut}</kbd>
            </button>
          </div>
        </header>

        <section className="home-section">
          <h2 className="home-section-title">
            <ClockIcon />
            {t("recentPages")}
          </h2>
          {recent.length > 0 ? (
            <div className="recent-grid">
              {recent.map(({ page, at }) => (
                <button
                  key={page.id}
                  type="button"
                  className="recent-card"
                  onClick={() => onOpenPage(page.id)}
                >
                  <PageGlyph icon={page.icon} />
                  <span className="recent-title">{page.title || t("untitledPage")}</span>
                  <span className="settings-description">{timeAgo(at)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="home-empty settings-description">{t("recentPagesEmpty")}</p>
          )}
        </section>

        {!templatesHidden && (
          <section className="home-section">
            <h2 className="home-section-title">
              <PlusIcon />
              {t("templatesTitle")}
              <button
                type="button"
                className="home-section-action"
                onClick={() => {
                  setTemplatesHidden(true);
                  onTemplatesHidden();
                }}
              >
                <CloseIcon />
                {t("hide")}
              </button>
            </h2>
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
          </section>
        )}
      </div>
    </div>
  );
}
