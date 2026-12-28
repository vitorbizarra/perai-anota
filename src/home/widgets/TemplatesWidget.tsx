import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { deleteTemplate, listTemplates, renameTemplate, type SavedTemplate } from "../../api/templates";
import { format, t } from "../../i18n";
import { CheckIcon, CloseIcon, DotsIcon, PencilIcon, PlusIcon, TrashIcon } from "../../sidebar/icons";
import { PageGlyph } from "../../sidebar/PageGlyph";
import { PAGE_TEMPLATES } from "../../templates/pageTemplates";
import { useConfirm } from "../../ui/confirm";
import { ContextMenu } from "../../ui/ContextMenu";
import { Dialog } from "../../ui/Dialog";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader } from "./shared";

/**
 * Pages to start from, as cards that fill the widget: three columns when it
 * is wide, two when it is medium, and a compact list when it is narrow. The
 * user's own templates, saved from a page's menu, come first.
 */
export function TemplatesWidget({ widget, context }: WidgetProps) {
  const { revision, onError } = context;
  const info = WIDGET_INFO[widget.kind];
  const confirm = useConfirm();
  const [saved, setSaved] = useState<SavedTemplate[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; template: SavedTemplate } | null>(null);
  const [renaming, setRenaming] = useState<SavedTemplate | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeRename = useCallback(() => setRenaming(null), []);

  const load = useCallback(() => {
    listTemplates().then(setSaved).catch(onError);
  }, [onError]);
  useEffect(load, [load, revision]);

  const remove = async (template: SavedTemplate) => {
    const confirmed = await confirm({
      title: t("deleteTemplateTitle"),
      description: format("deleteTemplateDescription", { title: template.title || t("untitledPage") }),
      confirmLabel: t("delete"),
      confirmIcon: <TrashIcon />,
      tone: "danger",
    });
    if (confirmed) deleteTemplate(template.id).then(load).catch(onError);
  };

  return (
    <>
      <WidgetHeader icon={info.icon} title={t(info.title)} />
      <div className="template-tiles">
        {saved.map((template) => {
          const title = template.title || t("untitledPage");
          return (
            <div
              key={template.id}
              className="template-tile-own"
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setMenu({ x: event.clientX, y: event.clientY, template });
              }}
            >
              <button
                type="button"
                className="template-tile"
                onClick={() => context.onUseSavedTemplate(template.id)}
                title={title}
              >
                <span className="template-tile-icon" aria-hidden="true">
                  <PageGlyph icon={template.icon} />
                </span>
                <span className="template-tile-text">
                  <span className="template-tile-name">{title}</span>
                  <span className="template-tile-description">{t("templateOwnDescription")}</span>
                </span>
              </button>
              <button
                type="button"
                className="icon-button template-tile-menu"
                aria-label={format("templateActions", { title })}
                title={format("templateActions", { title })}
                aria-haspopup="menu"
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  setMenu({ x: box.left, y: box.bottom + 4, template });
                }}
              >
                <DotsIcon />
              </button>
            </div>
          );
        })}
        {PAGE_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="template-tile"
            onClick={() => context.onUseTemplate(template)}
            title={`${t(template.label)}: ${t(template.description)}`}
          >
            <span className="template-tile-icon" aria-hidden="true">
              {template.icon}
            </span>
            <span className="template-tile-text">
              <span className="template-tile-name">{t(template.label)}</span>
              <span className="template-tile-description">{t(template.description)}</span>
            </span>
            <span className="template-tile-add" aria-hidden="true">
              <PlusIcon />
            </span>
          </button>
        ))}
      </div>
      {/* In the body: the widget is a size container, which would clip them. */}
      {menu &&
        createPortal(
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={closeMenu}
            entries={[
              { label: t("rename"), icon: <PencilIcon />, onSelect: () => setRenaming(menu.template) },
              { label: t("delete"), icon: <TrashIcon />, danger: true, onSelect: () => void remove(menu.template) },
            ]}
          />,
          document.body,
        )}
      {renaming &&
        createPortal(
          <RenameDialog
            template={renaming}
            onRename={(title) => {
              closeRename();
              renameTemplate(renaming.id, title).then(load).catch(onError);
            }}
            onClose={closeRename}
          />,
          document.body,
        )}
    </>
  );
}

function RenameDialog(props: { template: SavedTemplate; onRename: (title: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState(props.template.title);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim()) props.onRename(title.trim());
  };
  return (
    <Dialog title={t("renameTemplateTitle")} icon={<PencilIcon />} onClose={props.onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">{t("templateName")}</span>
          <input
            className="input"
            value={title}
            autoFocus
            onFocus={(event) => event.target.select()}
            onChange={(event) => setTitle(event.target.value)}
          />
          <span className="settings-description">{t("templateNameHint")}</span>
        </label>
        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="button" onClick={props.onClose}>
            <CloseIcon />
            {t("cancel")}
          </button>
          <button type="submit" className="button primary" disabled={!title.trim()}>
            <CheckIcon />
            {t("save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
