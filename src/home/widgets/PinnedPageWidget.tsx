import { useMemo, useState } from "react";

import { getLanguage, t } from "../../i18n";
import { ArrowRightIcon, SearchIcon } from "../../sidebar/icons";
import { PageGlyph } from "../../sidebar/PageGlyph";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { previewLines, usePageBlocks } from "./pagePreview";
import { WidgetEmpty, WidgetHeader } from "./shared";

const PICKER_PAGES = 50;

/** Lets the user choose the page to pin, filtering by title. */
function PagePicker({ context, onPick }: Pick<WidgetProps, "context"> & { onPick: (id: number) => void }) {
  const [query, setQuery] = useState("");
  const collator = useMemo(() => new Intl.Collator(getLanguage(), { sensitivity: "base" }), []);
  const needle = query.trim().toLocaleLowerCase();
  const matches = context.pages
    .filter((page) => (page.title || t("untitledPage")).toLocaleLowerCase().includes(needle))
    .sort((a, b) => collator.compare(a.title, b.title))
    .slice(0, PICKER_PAGES);
  return (
    <div className="widget-picker widget-interactive">
      <label className="widget-picker-search">
        <SearchIcon />
        <input
          value={query}
          placeholder={t("widgetPinnedPagePick")}
          aria-label={t("widgetPinnedPagePick")}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {matches.length > 0 ? (
        <ul className="widget-list">
          {matches.map((page) => (
            <li key={page.id}>
              <button type="button" className="widget-row" onClick={() => onPick(page.id)}>
                <PageGlyph icon={page.icon} />
                <span className="widget-row-title">{page.title || t("untitledPage")}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <WidgetEmpty>{t(context.pages.length ? "widgetPinnedPageNoMatch" : "widgetPinnedPageNoPages")}</WidgetEmpty>
      )}
    </div>
  );
}

/** The start of a chosen page. */
export function PinnedPageWidget({ widget, context, onChange }: WidgetProps) {
  const { revision, onError, onOpenPage } = context;
  const info = WIDGET_INFO[widget.kind];
  const page = context.pages.find((p) => p.id === widget.pageId);
  const pageId = page?.id;
  const blocks = usePageBlocks(pageId, revision, onError);

  if (!page) {
    return (
      <>
        <WidgetHeader icon={info.icon} title={t(info.title)} />
        {widget.pageId != null && <WidgetEmpty>{t("widgetPinnedPageMissing")}</WidgetEmpty>}
        <PagePicker context={context} onPick={(id) => onChange({ pageId: id })} />
      </>
    );
  }
  const lines = blocks ? previewLines(blocks) : [];
  return (
    <>
      <WidgetHeader
        icon={<PageGlyph icon={page.icon} />}
        title={page.title || t("untitledPage")}
        actions={
          <button
            type="button"
            className="widget-header-button"
            onClick={() => onOpenPage(page.id)}
            title={t("widgetOpenPage")}
            aria-label={t("widgetOpenPage")}
          >
            <ArrowRightIcon />
          </button>
        }
      />
      <button type="button" className="widget-pin-body" onClick={() => onOpenPage(page.id)}>
        {blocks && (lines.length > 0 ? lines : <WidgetEmpty>{t("widgetPinnedPageEmpty")}</WidgetEmpty>)}
      </button>
    </>
  );
}
