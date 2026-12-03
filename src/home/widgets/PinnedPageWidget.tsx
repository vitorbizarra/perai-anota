import { useEffect, useMemo, useState, type ReactNode } from "react";

import { getPage } from "../../api/pages";
import { inlineToText } from "../../editor/plainText";
import { getLanguage, t } from "../../i18n";
import { ArrowRightIcon, SearchIcon } from "../../sidebar/icons";
import { PageGlyph } from "../../sidebar/PageGlyph";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetEmpty, WidgetHeader } from "./shared";

/** Blocks shown at most: the widget only has room for the start of a page. */
const PREVIEW_BLOCKS = 40;
const PICKER_PAGES = 50;

interface BlockLike {
  type?: string;
  props?: { level?: unknown; checked?: unknown };
  content?: unknown;
  children?: BlockLike[];
}

/** The start of a page as plain lines: headings, paragraphs, lists and to-dos. */
function previewLines(blocks: BlockLike[]): ReactNode[] {
  const lines: ReactNode[] = [];
  const walk = (list: BlockLike[], depth: number) => {
    let number = 0;
    for (const block of list) {
      if (lines.length >= PREVIEW_BLOCKS) return;
      number = block.type === "numberedListItem" ? number + 1 : 0;
      const text = inlineToText(block.content).trim();
      if (text) {
        const key = lines.length;
        const style = depth ? { paddingLeft: `${depth * 14}px` } : undefined;
        switch (block.type) {
          case "heading":
            lines.push(
              <p key={key} className={`pin-line pin-heading pin-h${Number(block.props?.level) || 1}`} style={style}>
                {text}
              </p>,
            );
            break;
          case "checkListItem": {
            const checked = block.props?.checked === true;
            lines.push(
              <p key={key} className={checked ? "pin-line pin-todo checked" : "pin-line pin-todo"} style={style}>
                <span className="pin-box" aria-hidden="true" />
                {text}
              </p>,
            );
            break;
          }
          case "bulletListItem":
          case "toggleListItem":
            lines.push(
              <p key={key} className="pin-line pin-item" style={style}>
                <span className="pin-marker" aria-hidden="true">•</span>
                {text}
              </p>,
            );
            break;
          case "numberedListItem":
            lines.push(
              <p key={key} className="pin-line pin-item" style={style}>
                <span className="pin-marker" aria-hidden="true">{number}.</span>
                {text}
              </p>,
            );
            break;
          case "quote":
            lines.push(
              <p key={key} className="pin-line pin-quote" style={style}>
                {text}
              </p>,
            );
            break;
          default:
            lines.push(
              <p key={key} className="pin-line" style={style}>
                {text}
              </p>,
            );
        }
      }
      if (block.children?.length) walk(block.children, depth + 1);
    }
  };
  walk(blocks, 0);
  return lines;
}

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
  const [blocks, setBlocks] = useState<BlockLike[] | null>(null);

  useEffect(() => {
    if (pageId === undefined) return;
    let cancelled = false;
    getPage(pageId)
      .then((found) => {
        if (cancelled) return;
        try {
          const parsed: unknown = JSON.parse(found.content);
          setBlocks(Array.isArray(parsed) ? (parsed as BlockLike[]) : []);
        } catch {
          setBlocks([]);
        }
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [pageId, revision, onError]);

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
