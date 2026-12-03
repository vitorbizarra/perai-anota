import type { ComponentType } from "react";

import type { WidgetKind } from "../layout";
import type { WidgetProps } from "../widgetTypes";
import { AgendaWidget } from "./AgendaWidget";
import { GreetingWidget } from "./GreetingWidget";
import { MonthWidget } from "./MonthWidget";
import { FavoritesWidget, RecentWidget } from "./PageListWidgets";
import { PinnedPageWidget } from "./PinnedPageWidget";
import { QuickNoteWidget } from "./QuickNoteWidget";
import { TasksWidget } from "./TasksWidget";
import { TemplatesWidget } from "./TemplatesWidget";

export const WIDGET_COMPONENTS: Record<WidgetKind, ComponentType<WidgetProps>> = {
  greeting: GreetingWidget,
  recent: RecentWidget,
  favorites: FavoritesWidget,
  agenda: AgendaWidget,
  month: MonthWidget,
  quickNote: QuickNoteWidget,
  templates: TemplatesWidget,
  pinnedPage: PinnedPageWidget,
  tasks: TasksWidget,
};
