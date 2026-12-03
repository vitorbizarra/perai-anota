import { useEffect, useState } from "react";

import { listOpenTasks, type OpenTask } from "../../api/home";
import { format, t } from "../../i18n";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetEmpty, WidgetHeader } from "./shared";

/** The to-dos not checked yet, from every page, each linking to its page. */
export function TasksWidget({ widget, context }: WidgetProps) {
  const { workspaceId, revision, onError, onOpenPage } = context;
  const [tasks, setTasks] = useState<OpenTask[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listOpenTasks(workspaceId)
      .then((found) => {
        if (!cancelled) setTasks(found);
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [workspaceId, revision, onError]);

  const info = WIDGET_INFO[widget.kind];
  const pages = new Map(context.pages.map((page) => [page.id, page]));
  // A task of a page not listed (e.g. archived) has nowhere to link to.
  const shown = (tasks ?? []).filter((task) => pages.has(task.pageId));
  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          shown.length > 0 && (
            <span className="widget-count" title={format("widgetTasksCount", { count: String(shown.length) })}>
              {shown.length}
            </span>
          )
        }
      />
      {tasks &&
        (shown.length > 0 ? (
          <ul className="widget-list">
            {shown.map((task, index) => {
              const page = pages.get(task.pageId);
              return (
                <li key={`${task.pageId}:${task.blockId ?? index}`}>
                  <button type="button" className="widget-row widget-task" onClick={() => onOpenPage(task.pageId)}>
                    <span className="pin-box" aria-hidden="true" />
                    <span className="widget-row-title">{task.text}</span>
                    <span className="widget-row-meta">{page?.title || t("untitledPage")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <WidgetEmpty>{t("widgetTasksEmpty")}</WidgetEmpty>
        ))}
    </>
  );
}
