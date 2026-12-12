import { createReactBlockSpec } from "@blocknote/react";

import { openUrl, resolveMediaUrl } from "../api/media";
import { t } from "../i18n";
import { GlobeIcon } from "../sidebar/icons";

/**
 * A link shown as a card: the page's title, description and picture, read
 * once when the card was made (see `link_preview.rs`) and kept in the page,
 * the picture in the media folder. Opening the page never goes online. In
 * Markdown it is a plain link. The address is `href`: BlockNote takes a
 * block with a `url` for a file and offers to replace or download it.
 */
export const linkCardSpec = createReactBlockSpec(
  {
    type: "linkCard",
    propSchema: {
      href: { default: "" },
      title: { default: "" },
      description: { default: "" },
      image: { default: "" },
      siteName: { default: "" },
    },
    content: "none",
  },
  {
    render: ({ block }) => {
      const { href: url, title, description, image, siteName } = block.props;
      let host = url;
      try {
        host = new URL(url).host.replace(/^www\./, "");
      } catch {
        // Keep the address as written.
      }
      return (
        <div
          className="link-card"
          role="link"
          tabIndex={0}
          title={`${t("linkCardOpen")} ${url}`}
          contentEditable={false}
          onClick={() => void openUrl(url).catch((err: unknown) => console.error(err))}
          onKeyDown={(event) => {
            if (event.key === "Enter") void openUrl(url).catch((err: unknown) => console.error(err));
          }}
        >
          <div className="link-card-text">
            <div className="link-card-title">{title || host}</div>
            {description && <div className="link-card-description">{description}</div>}
            <div className="link-card-site">
              <GlobeIcon />
              <span>{siteName && siteName !== host ? `${siteName} · ${host}` : host}</span>
            </div>
          </div>
          {image && <img className="link-card-image" src={resolveMediaUrl(image)} alt="" draggable={false} />}
        </div>
      );
    },
    toExternalHTML: ({ block }) => <a href={block.props.href}>{block.props.title || block.props.href}</a>,
  },
);
