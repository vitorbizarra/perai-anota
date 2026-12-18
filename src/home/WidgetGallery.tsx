import { useMemo, useState } from "react";

import { t, type MessageKey } from "../i18n";
import { CheckIcon, LayoutIcon, PlusIcon, SearchIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { WIDGET_SPECS, type Widget, type WidgetKind } from "./layout";
import { WIDGET_INFO } from "./widgetCatalog";
import { WidgetSketch } from "./WidgetSketch";
import { IS_MOBILE } from "../platform";

/** The gallery's sections, in order; every kind belongs to one. */
const CATEGORIES: { title: MessageKey; kinds: WidgetKind[] }[] = [
  { title: "widgetCategoryEssentials", kinds: ["greeting", "clock", "pet"] },
  { title: "widgetCategoryPages", kinds: ["recent", "favorites", "labelPages", "pinnedPage", "templates", "tasks", "quickNote"] },
  { title: "widgetCategoryWriting", kinds: ["activity", "onThisDay", "randomPage"] },
  { title: "widgetCategoryTime", kinds: ["agenda", "month", "holidays"] },
  { title: "widgetCategoryRoutine", kinds: ["habits", "mood", "checklist"] },
  { title: "widgetCategoryFocus", kinds: ["pomodoro", "countdown", "timeProgress"] },
];

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** The widgets that can be added, by section, saying which ones are already on the screen. */
export function WidgetGallery(props: {
  widgets: readonly Widget[];
  onAdd: (kind: WidgetKind) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const present = new Set(props.widgets.map((widget) => widget.kind));
  const sections = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    return CATEGORIES.map(({ title, kinds }) => ({
      title,
      kinds: kinds.filter((kind) => {
        const text = normalize(`${t(WIDGET_INFO[kind].title)} ${t(WIDGET_INFO[kind].description)}`);
        return words.every((word) => text.includes(word));
      }),
    })).filter((section) => section.kinds.length > 0);
  }, [query]);

  return (
    <Dialog
      title={t("widgetGalleryTitle")}
      description={t("widgetGalleryDescription")}
      icon={<LayoutIcon />}
      className="widget-gallery-dialog"
      onClose={props.onClose}
    >
      <label className="widget-gallery-search">
        <SearchIcon />
        <input
          className="input"
          type="search"
          value={query}
          placeholder={t("widgetGallerySearch")}
          aria-label={t("widgetGallerySearch")}
          // On a phone the keyboard would cover the list, which is tapped more than searched.
          autoFocus={!IS_MOBILE}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="widget-gallery">
        {sections.length === 0 && <p className="widget-gallery-empty">{t("widgetGalleryEmpty")}</p>}
        {sections.map((section) => (
          <section key={section.title} className="widget-gallery-section">
            <h3 className="widget-gallery-heading">{t(section.title)}</h3>
            <div className="widget-gallery-grid">
              {section.kinds.map((kind) => {
                const info = WIDGET_INFO[kind];
                const spec = WIDGET_SPECS[kind];
                const added = present.has(kind) && !spec.multiple;
                return (
                  <button
                    key={kind}
                    type="button"
                    className="widget-option"
                    disabled={added}
                    onClick={() => props.onAdd(kind)}
                  >
                    <span className="widget-option-preview" aria-hidden="true">
                      <WidgetSketch kind={kind} />
                      {added ? (
                        <span className="widget-option-badge">
                          <CheckIcon />
                          {t("widgetAlreadyAdded")}
                        </span>
                      ) : (
                        <span className="widget-option-add">
                          <PlusIcon />
                        </span>
                      )}
                    </span>
                    <span className="widget-option-body">
                      <span className="widget-option-head">
                        <span className="widget-option-icon">{info.icon}</span>
                        <span className="widget-option-title">{t(info.title)}</span>
                        <span className="widget-option-size" title={t("widgetDefaultSize")}>
                          {spec.defaultW}×{spec.defaultH}
                        </span>
                      </span>
                      <span className="widget-option-description">{t(info.description)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
