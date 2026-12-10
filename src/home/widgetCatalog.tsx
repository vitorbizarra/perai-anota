import type { ReactNode } from "react";

import type { MessageKey } from "../i18n";
import {
  ActivityIcon,
  AgendaIcon,
  CalendarIcon,
  ChecklistIcon,
  ClockIcon,
  FlagIcon,
  FlameIcon,
  HistoryIcon,
  OnThisDayIcon,
  PearIcon,
  SmileIcon,
  HourglassIcon,
  ProgressIcon,
  ShuffleIcon,
  TimerIcon,
  NoteIcon,
  PinIcon,
  PlusIcon,
  StarIcon,
  SunIcon,
  TagIcon,
  TasksIcon,
} from "../sidebar/icons";
import type { WidgetKind } from "./layout";

/** How a kind of widget is named and pictured, in its header and in the gallery. */
export interface WidgetInfo {
  icon: ReactNode;
  title: MessageKey;
  description: MessageKey;
}

export const WIDGET_INFO: Record<WidgetKind, WidgetInfo> = {
  greeting: { icon: <SunIcon />, title: "widgetGreeting", description: "widgetGreetingDescription" },
  clock: { icon: <ClockIcon />, title: "widgetClock", description: "widgetClockDescription" },
  recent: { icon: <HistoryIcon />, title: "recentPages", description: "widgetRecentDescription" },
  favorites: { icon: <StarIcon />, title: "widgetFavorites", description: "widgetFavoritesDescription" },
  agenda: { icon: <AgendaIcon />, title: "widgetAgenda", description: "widgetAgendaDescription" },
  month: { icon: <CalendarIcon />, title: "widgetMonth", description: "widgetMonthDescription" },
  quickNote: { icon: <NoteIcon />, title: "widgetQuickNote", description: "widgetQuickNoteDescription" },
  templates: { icon: <PlusIcon />, title: "widgetTemplates", description: "widgetTemplatesDescription" },
  pinnedPage: { icon: <PinIcon />, title: "widgetPinnedPage", description: "widgetPinnedPageDescription" },
  tasks: { icon: <TasksIcon />, title: "widgetTasks", description: "widgetTasksDescription" },
  checklist: { icon: <ChecklistIcon />, title: "widgetChecklist", description: "widgetChecklistDescription" },
  countdown: { icon: <HourglassIcon />, title: "widgetCountdown", description: "widgetCountdownDescription" },
  pomodoro: { icon: <TimerIcon />, title: "widgetPomodoro", description: "widgetPomodoroDescription" },
  randomPage: { icon: <ShuffleIcon />, title: "widgetRandomPage", description: "widgetRandomPageDescription" },
  timeProgress: { icon: <ProgressIcon />, title: "widgetTimeProgress", description: "widgetTimeProgressDescription" },
  holidays: { icon: <FlagIcon />, title: "widgetHolidays", description: "widgetHolidaysDescription" },
  activity: { icon: <ActivityIcon />, title: "widgetActivity", description: "widgetActivityDescription" },
  onThisDay: { icon: <OnThisDayIcon />, title: "widgetOnThisDay", description: "widgetOnThisDayDescription" },
  pet: { icon: <PearIcon />, title: "widgetPet", description: "widgetPetDescription" },
  mood: { icon: <SmileIcon />, title: "widgetMood", description: "widgetMoodDescription" },
  habits: { icon: <FlameIcon />, title: "widgetHabits", description: "widgetHabitsDescription" },
  labelPages: { icon: <TagIcon />, title: "widgetLabelPages", description: "widgetLabelPagesDescription" },
};
