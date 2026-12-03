import { t } from "../i18n";
import { CheckIcon, LayoutIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { WIDGET_KINDS, WIDGET_SPECS, type Widget, type WidgetKind } from "./layout";
import { WIDGET_INFO } from "./widgetCatalog";

/** The widgets that can be added, saying which ones are already on the screen. */
export function WidgetGallery(props: {
  widgets: readonly Widget[];
  onAdd: (kind: WidgetKind) => void;
  onClose: () => void;
}) {
  const present = new Set(props.widgets.map((widget) => widget.kind));
  return (
    <Dialog
      title={t("widgetGalleryTitle")}
      description={t("widgetGalleryDescription")}
      icon={<LayoutIcon />}
      className="widget-gallery-dialog"
      onClose={props.onClose}
    >
      <div className="widget-gallery">
        {WIDGET_KINDS.map((kind) => {
          const info = WIDGET_INFO[kind];
          const added = present.has(kind) && !WIDGET_SPECS[kind].multiple;
          return (
            <button
              key={kind}
              type="button"
              className="widget-option"
              disabled={added}
              onClick={() => props.onAdd(kind)}
            >
              <span className="icon-tile">{info.icon}</span>
              <span className="widget-option-text">
                <span className="widget-option-title">{t(info.title)}</span>
                <span className="settings-description">{t(info.description)}</span>
                {added && (
                  <span className="widget-option-added">
                    <CheckIcon />
                    {t("widgetAlreadyAdded")}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
