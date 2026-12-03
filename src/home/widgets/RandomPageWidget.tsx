import { useState } from "react";

import { t } from "../../i18n";
import { ShuffleIcon } from "../../sidebar/icons";
import { PageGlyph } from "../../sidebar/PageGlyph";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { previewLines, usePageBlocks } from "./pagePreview";
import { WidgetEmpty, WidgetHeader } from "./shared";

/** Any page but the one shown, at random. */
function pickPage(ids: readonly number[], current: number | null): number | null {
  const others = ids.length > 1 ? ids.filter((id) => id !== current) : ids;
  return others.length ? others[Math.floor(Math.random() * others.length)] : null;
}

/** A page of the workspace at random, to come back to forgotten notes. */
export function RandomPageWidget({ widget, context }: WidgetProps) {
  const { revision, onError, onOpenPage } = context;
  const info = WIDGET_INFO[widget.kind];
  const ids = context.pages.map((page) => page.id);
  const [picked, setPicked] = useState<number | null>(() => pickPage(ids, null));
  // The page shown went to the trash: show another.
  const page = context.pages.find((p) => p.id === picked);
  if (!page && ids.length > 0) {
    const next = pickPage(ids, null);
    if (next !== picked) setPicked(next);
  }
  const blocks = usePageBlocks(page?.id, revision, onError);
  const lines = blocks ? previewLines(blocks) : [];

  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          ids.length > 1 && (
            <button
              type="button"
              className="widget-header-button"
              onClick={() => setPicked(pickPage(ids, picked))}
              title={t("widgetRandomPageAnother")}
              aria-label={t("widgetRandomPageAnother")}
            >
              <ShuffleIcon />
            </button>
          )
        }
      />
      {page ? (
        <button type="button" className="widget-pin-body" onClick={() => onOpenPage(page.id)}>
          <span className="widget-random-title">
            <PageGlyph icon={page.icon} />
            {page.title || t("untitledPage")}
          </span>
          {blocks && (lines.length > 0 ? lines : <WidgetEmpty>{t("widgetPinnedPageEmpty")}</WidgetEmpty>)}
        </button>
      ) : (
        <WidgetEmpty>{t("widgetRandomPageEmpty")}</WidgetEmpty>
      )}
    </>
  );
}
