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
import { IS_MOBILE } from "../platform";
import { SEARCH_SHORTCUT_LABEL } from "../sidebar/Sidebar";
import type { TourStep } from "./Tour";

/** The steps that point at the sidebar, which a narrow screen keeps in its drawer. */
export const SIDEBAR_TOUR_TARGETS: ReadonlySet<string> = new Set([
  "workspaces",
  "search",
  "calendar",
  "pages",
  "trash",
  "settings",
]);

/**
 * The tour, in screen order: the sidebar from top to bottom, then settings.
 * A phone or tablet is told about taps instead of the mouse and shortcuts.
 */
export function tourSteps(): TourStep[] {
  if (IS_MOBILE) return mobileTourSteps();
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

function mobileTourSteps(): TourStep[] {
  return [
    { title: "tourWelcomeTitle", body: "tourWelcomeBody", icon: <HomeIcon /> },
    { target: "workspaces", title: "tourWorkspacesTitle", body: "tourWorkspacesBody", icon: <StarIcon /> },
    { target: "search", title: "tourSearchTitle", body: "tourSearchBodyMobile", icon: <SearchIcon /> },
    {
      target: "calendar",
      title: "tourCalendarTitle",
      body: "tourCalendarBodyMobile",
      tips: ["tourCalendarTipAddMobile", "tourCalendarTipDays"],
      icon: <CalendarIcon />,
    },
    { target: "pages", title: "tourPagesTitle", body: "tourPagesBodyMobile", icon: <PlusIcon /> },
    { target: "templates", title: "tourTemplatesTitle", body: "tourTemplatesBody", icon: <PlusIcon /> },
    {
      title: "tourEditorTitle",
      body: "tourEditorBody",
      tips: ["tourEditorTipSlash", "tourEditorTipFormatMobile", "tourEditorTipMenuMobile"],
      icon: <PencilIcon />,
    },
    { target: "trash", title: "tourTrashTitle", body: "tourTrashBody", icon: <TrashIcon /> },
    { target: "settings", title: "tourSettingsTitle", body: "tourSettingsBodyMobile", icon: <GearIcon /> },
    { title: "tourDoneTitle", body: "tourDoneBody", icon: <CheckIcon /> },
  ];
}
