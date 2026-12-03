import { format, t, type MessageKey } from "../../i18n";
import { PlusIcon, SearchIcon } from "../../sidebar/icons";
import type { WidgetProps } from "../widgetTypes";
import { useNow } from "./shared";

function greetingKey(hour: number): MessageKey {
  if (hour >= 5 && hour < 12) return "greetingMorning";
  if (hour >= 12 && hour < 18) return "greetingAfternoon";
  return "greetingEvening";
}

/** "Good morning", the workspace, and shortcuts to create and search. */
export function GreetingWidget({ context }: WidgetProps) {
  // Re-render when the hour changes the greeting.
  const now = useNow();
  return (
    <div className="widget-greeting">
      <h1 className="home-greeting">{t(greetingKey(now.getHours()))}</h1>
      <p className="settings-description">{format("homeWorkspace", { workspace: context.workspaceName })}</p>
      <div className="home-actions">
        <button type="button" className="button primary" onClick={context.onCreatePage}>
          <PlusIcon />
          {t("newPage")}
        </button>
        <button type="button" className="button" onClick={context.onSearch}>
          <SearchIcon />
          {t("search")}
          <kbd>{context.searchShortcut}</kbd>
        </button>
      </div>
    </div>
  );
}
