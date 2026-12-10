import type { ComponentType } from "react";

import type { WidgetKind } from "../layout";
import type { WidgetProps } from "../widgetTypes";
import { AgendaWidget } from "./AgendaWidget";
import { ChecklistWidget } from "./ChecklistWidget";
import { ClockWidget } from "./ClockWidget";
import { CountdownWidget } from "./CountdownWidget";
import { HolidaysWidget } from "./HolidaysWidget";
import { PomodoroWidget } from "./PomodoroWidget";
import { RandomPageWidget } from "./RandomPageWidget";
import { TimeProgressWidget } from "./TimeProgressWidget";
import { GreetingWidget } from "./GreetingWidget";
import { MonthWidget } from "./MonthWidget";
import { FavoritesWidget, RecentWidget } from "./PageListWidgets";
import { PinnedPageWidget } from "./PinnedPageWidget";
import { LabelPagesWidget } from "./LabelPagesWidget";
import { ActivityWidget } from "./ActivityWidget";
import { HabitsWidget } from "./HabitsWidget";
import { MoodWidget } from "./MoodWidget";
import { OnThisDayWidget } from "./OnThisDayWidget";
import { PetWidget } from "./PetWidget";
import { QuickNoteWidget } from "./QuickNoteWidget";
import { TasksWidget } from "./TasksWidget";
import { TemplatesWidget } from "./TemplatesWidget";

export const WIDGET_COMPONENTS: Record<WidgetKind, ComponentType<WidgetProps>> = {
  greeting: GreetingWidget,
  clock: ClockWidget,
  recent: RecentWidget,
  favorites: FavoritesWidget,
  labelPages: LabelPagesWidget,
  agenda: AgendaWidget,
  month: MonthWidget,
  quickNote: QuickNoteWidget,
  templates: TemplatesWidget,
  pinnedPage: PinnedPageWidget,
  tasks: TasksWidget,
  checklist: ChecklistWidget,
  countdown: CountdownWidget,
  pomodoro: PomodoroWidget,
  randomPage: RandomPageWidget,
  timeProgress: TimeProgressWidget,
  holidays: HolidaysWidget,
  activity: ActivityWidget,
  onThisDay: OnThisDayWidget,
  pet: PetWidget,
  mood: MoodWidget,
  habits: HabitsWidget,
};
