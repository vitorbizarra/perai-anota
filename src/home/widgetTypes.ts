import type { Label } from "../api/labels";
import type { PageSummary } from "../api/pages";
import type { PageTemplate } from "../templates/pageTemplates";
import type { Widget } from "./layout";

/** A recently opened page, with when it was opened. */
export interface RecentPage {
  page: PageSummary;
  at: number;
}

/** What the start screen gives every widget. */
export interface HomeContext {
  workspaceId: number;
  workspaceName: string;
  /** The workspace's active pages. */
  pages: readonly PageSummary[];
  /** The workspace's labels. */
  labels: readonly Label[];
  /** Pages opened recently, most recent first. */
  recent: readonly RecentPage[];
  /** Changes when another process (e.g. an assistant over MCP) edits the data. */
  revision: number;
  searchShortcut: string;
  onOpenPage: (id: number) => void;
  onCreatePage: () => void;
  onSearch: () => void;
  onUseTemplate: (template: PageTemplate) => void;
  /** Creates a page from one of the user's own templates. */
  onUseSavedTemplate: (id: number) => void;
  /** Opens the calendar, on a day (YYYY-MM-DD) or on today. */
  onOpenCalendar: (date?: string) => void;
  onError: (err: unknown) => void;
}

export interface WidgetProps {
  widget: Widget;
  context: HomeContext;
  /** Whether the start screen is being arranged: content stays still meanwhile. */
  editing: boolean;
  /** Changes the widget's own settings (e.g. the pinned page). */
  onChange: (patch: Partial<Widget>) => void;
}
