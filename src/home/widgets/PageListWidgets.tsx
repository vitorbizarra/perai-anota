import { formatRecentTime, useDateFormats } from "../../dateFormats";
import { getLanguage, t } from "../../i18n";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { PageRows, WidgetEmpty, WidgetHeader } from "./shared";

/** The pages opened last, with when. */
export function RecentWidget({ widget, context }: WidgetProps) {
  // Re-render the times when their format changes.
  useDateFormats();
  const info = WIDGET_INFO[widget.kind];
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      {context.recent.length > 0 ? (
        <PageRows
          items={context.recent.map(({ page, at }) => ({ page, meta: formatRecentTime(new Date(at)) }))}
          labels={context.labels}
          onOpen={context.onOpenPage}
        />
      ) : (
        <WidgetEmpty>{t("recentPagesEmpty")}</WidgetEmpty>
      )}
    </>
  );
}

/** The pages marked as favorites, by title. */
export function FavoritesWidget({ widget, context }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const collator = new Intl.Collator(getLanguage());
  const favorites = context.pages
    .filter((page) => page.favorite)
    .sort((a, b) => collator.compare(a.title || t("untitledPage"), b.title || t("untitledPage")));
  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      {favorites.length > 0 ? (
        <PageRows
          items={favorites.map((page) => ({ page }))}
          labels={context.labels}
          onOpen={context.onOpenPage}
        />
      ) : (
        <WidgetEmpty>{t("widgetFavoritesEmpty")}</WidgetEmpty>
      )}
    </>
  );
}
