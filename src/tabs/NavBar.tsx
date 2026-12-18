import type { ReactNode } from "react";

import type { PageSummary } from "../api/pages";
import { t } from "../i18n";
import { ArrowLeftIcon, ArrowRightIcon } from "../sidebar/icons";
import { PageGlyph } from "../sidebar/PageGlyph";
import type { TabLocation } from "./tabs";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const BACK_SHORTCUT_LABEL = IS_MAC ? "⌘[" : "Alt+←";
const FORWARD_SHORTCUT_LABEL = IS_MAC ? "⌘]" : "Alt+→";

interface NavBarProps {
  location: TabLocation;
  pagesById: ReadonlyMap<number, PageSummary>;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  /** Opens a page of the path; `newTab` with Ctrl+click or the middle button. */
  onOpenPage: (id: number, newTab: boolean) => void;
  /** Shown at the left end, before back and forward. */
  leading?: ReactNode;
  /** Shown at the right end, e.g. the page's toolbar. */
  trailing?: ReactNode;
}

/** The page and the pages above it, from the top level down. */
function pathTo(pageId: number, pagesById: ReadonlyMap<number, PageSummary>): PageSummary[] {
  const path: PageSummary[] = [];
  const seen = new Set<number>();
  let page = pagesById.get(pageId);
  while (page && !seen.has(page.id)) {
    seen.add(page.id);
    path.unshift(page);
    page = page.parentId === null ? undefined : pagesById.get(page.parentId);
  }
  return path;
}

/** Back and forward for the active tab, then where it is. */
export function NavBar(props: NavBarProps) {
  const { location, pagesById } = props;
  const path = location.kind === "page" ? pathTo(location.pageId, pagesById) : [];

  return (
    <div className="nav-bar">
      {props.leading}
      <button
        type="button"
        className="icon-button"
        onClick={props.onBack}
        disabled={!props.canGoBack}
        aria-label={t("navBack")}
        title={`${t("navBack")} (${BACK_SHORTCUT_LABEL})`}
      >
        <ArrowLeftIcon />
      </button>
      <button
        type="button"
        className="icon-button"
        onClick={props.onForward}
        disabled={!props.canGoForward}
        aria-label={t("navForward")}
        title={`${t("navForward")} (${FORWARD_SHORTCUT_LABEL})`}
      >
        <ArrowRightIcon />
      </button>
      <nav className="nav-path" aria-label={t("pagePath")}>
        {location.kind === "home" && <span className="nav-path-current">{t("home")}</span>}
        {location.kind === "calendar" && <span className="nav-path-current">{t("calendar")}</span>}
        {path.map((page, index) => {
          const title = page.title || t("untitledPage");
          const last = index === path.length - 1;
          return (
            <span key={page.id} className="nav-path-item">
              {index > 0 && (
                <span className="nav-path-separator" aria-hidden="true">
                  /
                </span>
              )}
              {last ? (
                <span className="nav-path-current" aria-current="page">
                  <PageGlyph icon={page.icon} />
                  <span className="nav-path-title">{title}</span>
                </span>
              ) : (
                <button
                  type="button"
                  className="nav-path-link"
                  onClick={(event) => props.onOpenPage(page.id, event.ctrlKey || event.metaKey)}
                  onMouseDown={(event) => {
                    if (event.button === 1) event.preventDefault();
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) props.onOpenPage(page.id, true);
                  }}
                >
                  <PageGlyph icon={page.icon} />
                  <span className="nav-path-title">{title}</span>
                </button>
              )}
            </span>
          );
        })}
      </nav>
      {props.trailing}
    </div>
  );
}
