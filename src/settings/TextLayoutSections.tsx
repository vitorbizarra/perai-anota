import {
  APPEARANCE_DEFAULTS,
  DENSITIES,
  PAGE_FONTS,
  setAppearance,
  TEXT_SIZES,
  useAppearance,
  type Appearance,
} from "../appearance";
import { t, type MessageKey } from "../i18n";
import { ArrowRightIcon, ClockIcon, DensityIcon, RestoreIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";
import { Switch } from "../ui/Switch";
import { ChoiceRow } from "./ChoiceRow";

const FONT_LABELS: Record<Appearance["font"], MessageKey> = {
  default: "fontDefault",
  serif: "fontSerif",
  mono: "fontMono",
};

const SIZE_LABELS: Record<Appearance["textSize"], { label: MessageKey; description: MessageKey }> = {
  small: { label: "textSizeSmall", description: "textSizeSmallDescription" },
  default: { label: "textSizeDefault", description: "textSizeDefaultDescription" },
  large: { label: "textSizeLarge", description: "textSizeLargeDescription" },
};

const DENSITY_LABELS: Record<Appearance["density"], { label: MessageKey; description: MessageKey }> = {
  comfortable: { label: "densityComfortable", description: "densityComfortableDescription" },
  compact: { label: "densityCompact", description: "densityCompactDescription" },
};

/**
 * A small page in the chosen font, size and density. It reads the same CSS
 * variables as the editor, so it changes as soon as an option is picked.
 */
function AppearancePreview() {
  return (
    <div className="appearance-preview" aria-hidden="true">
      <div className="appearance-preview-title">{t("previewTitle")}</div>
      <p>{t("previewText")}</p>
      <ul>
        <li>{t("previewItem1")}</li>
        <li>{t("previewItem2")}</li>
        <li>{t("previewItem3")}</li>
      </ul>
    </div>
  );
}

/** Puts back the defaults of the given preferences; disabled while they are. */
function ResetButton({ keys }: { keys: (keyof Appearance)[] }) {
  const appearance = useAppearance();
  const isDefault = keys.every((key) => appearance[key] === APPEARANCE_DEFAULTS[key]);
  return (
    <button
      type="button"
      className="button settings-group-reset"
      disabled={isDefault}
      onClick={() => {
        for (const key of keys) setAppearance(key, APPEARANCE_DEFAULTS[key]);
      }}
    >
      <RestoreIcon />
      {t("appearanceReset")}
    </button>
  );
}

/** Appearance › Text: the font and size of page text. */
export function TextSection() {
  const { font, textSize } = useAppearance();
  return (
    <>
      <section className="settings-group">
        <AppearancePreview />
      </section>

      <section className="settings-group">
        <h3>{t("pageFontTitle")}</h3>
        <p className="settings-description">{t("pageFontDescription")}</p>
        <div className="font-options" role="radiogroup" aria-label={t("pageFontTitle")}>
          {PAGE_FONTS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={font === option}
              className={font === option ? "font-option selected" : "font-option"}
              data-font={option}
              onClick={() => setAppearance("font", option)}
            >
              <span className="font-option-sample">Ag</span>
              <span className="font-option-label">{t(FONT_LABELS[option])}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("textSizeTitle")}</h3>
        <p className="settings-description">{t("textSizeDescription")}</p>
        <div className="setting-rows" role="radiogroup" aria-label={t("textSizeTitle")}>
          {TEXT_SIZES.map((option) => (
            <ChoiceRow
              key={option}
              selected={textSize === option}
              tile={
                <span className="icon-tile text-size-tile" data-size={option}>
                  A
                </span>
              }
              label={t(SIZE_LABELS[option].label)}
              description={t(SIZE_LABELS[option].description)}
              onSelect={() => setAppearance("textSize", option)}
            />
          ))}
        </div>
        <ResetButton keys={["font", "textSize"]} />
      </section>
    </>
  );
}

/** Appearance › Layout: how much space pages and the sidebar use. */
export function LayoutSection() {
  const { density, pageStats, pageSequence } = useAppearance();
  return (
    <>
      <section className="settings-group">
        <AppearancePreview />
      </section>

      <section className="settings-group">
        <h3>{t("densityTitle")}</h3>
        <p className="settings-description">{t("densityDescription")}</p>
        <div className="setting-rows" role="radiogroup" aria-label={t("densityTitle")}>
          {DENSITIES.map((option) => (
            <ChoiceRow
              key={option}
              selected={density === option}
              tile={
                <span className="icon-tile">
                  <DensityIcon compact={option === "compact"} />
                </span>
              }
              label={t(DENSITY_LABELS[option].label)}
              description={t(DENSITY_LABELS[option].description)}
              onSelect={() => setAppearance("density", option)}
            />
          ))}
        </div>
        <ResetButton keys={["density"]} />
      </section>

      <section className="settings-group">
        <h3>{t("pageEndTitle")}</h3>
        <div className="setting-rows">
          <SettingRow
            icon={<ClockIcon />}
            title={t("pageStatsTitle")}
            description={t("pageStatsDescription")}
            action={
              <Switch
                label={t("pageStatsTitle")}
                checked={pageStats}
                onChange={(checked) => setAppearance("pageStats", checked)}
              />
            }
          />
          <SettingRow
            icon={<ArrowRightIcon />}
            title={t("pageSequence")}
            description={t("pageSequenceDescription")}
            action={
              <Switch
                label={t("pageSequence")}
                checked={pageSequence}
                onChange={(checked) => setAppearance("pageSequence", checked)}
              />
            }
          />
        </div>
      </section>
    </>
  );
}
