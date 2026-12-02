import {
  CalendarIcon,
  GearIcon,
  HomeIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
  CheckIcon,
} from "../sidebar/icons";
import { SEARCH_SHORTCUT_LABEL } from "../sidebar/Sidebar";
import type { TourStep } from "./Tour";

/** The tour, in screen order: the sidebar from top to bottom, then settings. */
export function tourSteps(): TourStep[] {
  return [
    { title: "tourWelcomeTitle", body: "tourWelcomeBody", icon: <HomeIcon /> },
    { target: "workspaces", title: "tourWorkspacesTitle", body: "tourWorkspacesBody", icon: <StarIcon /> },
    {
      target: "search",
      title: "tourSearchTitle",
      body: "tourSearchBody",
      values: { shortcut: SEARCH_SHORTCUT_LABEL },
      icon: <SearchIcon />,
    },
    {
      target: "calendar",
      title: "tourCalendarTitle",
      body: "tourCalendarBody",
      tips: ["tourCalendarTipAdd", "tourCalendarTipSelect", "tourCalendarTipDays"],
      icon: <CalendarIcon />,
    },
    { target: "pages", title: "tourPagesTitle", body: "tourPagesBody", icon: <PlusIcon /> },
    { target: "templates", title: "tourTemplatesTitle", body: "tourTemplatesBody", icon: <PlusIcon /> },
    {
      title: "tourEditorTitle",
      body: "tourEditorBody",
      tips: ["tourEditorTipSlash", "tourEditorTipBlock", "tourEditorTipSelect", "tourEditorTipMenu"],
      icon: <PencilIcon />,
    },
    { target: "trash", title: "tourTrashTitle", body: "tourTrashBody", icon: <TrashIcon /> },
    { target: "settings", title: "tourSettingsTitle", body: "tourSettingsBody", icon: <GearIcon /> },
    { title: "tourDoneTitle", body: "tourDoneBody", icon: <CheckIcon /> },
  ];
}
