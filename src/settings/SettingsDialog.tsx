import { useEffect, useState, type ReactNode } from "react";

import { appInfo, type AppInfo } from "../api/app";
import {
  BACKUP_FREQUENCIES,
  chooseAutoBackupFolder,
  getAutoBackup,
  onAutoBackup,
  runAutoBackup,
  setAutoBackup,
  type AutoBackup,
} from "../api/autoBackup";
import { translateError } from "../i18n/errors";
import {
  format,
  LANGUAGES,
  locale,
  setLanguage,
  systemLanguage,
  t,
  useLanguage,
  useLanguagePreference,
  type Language,
  type MessageKey,
} from "../i18n";
import {
  ArrowLeftIcon,
  AlertIcon,
  BellIcon,
  CheckIcon,
  CalendarIcon,
  SyncIcon,
  TrayIcon,
  ChevronIcon,
  DensityIcon,
  ClockIcon,
  CloseIcon,
  CopyIcon,
  DatabaseIcon,
  DownloadIcon,
  FileTextIcon,
  ArchiveIcon,
  FolderIcon,
  NotebookIcon,
  GlobeIcon,
  HomeIcon,
  InfoIcon,
  HashIcon,
  LockIcon,
  MapIcon,
  PanelLeftIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  PlugIcon,
  RefreshIcon,
  RestoreIcon,
  SunIcon,
  TextIcon,
  TrashIcon,
  UploadIcon,
} from "../sidebar/icons";
import {
  formatRecentTime,
  formatTemplateDate,
  formatTime,
  formatTrashDate,
  HOUR_CYCLES,
  isDefaultDateFormats,
  RECENT_TIME_FORMATS,
  resetDateFormats,
  setDateFormat,
  TEMPLATE_DATE_FORMATS,
  TRASH_DATE_FORMATS,
  useDateFormats,
  type DateFormats,
} from "../dateFormats";
import { CUSTOM_THEME_DEFAULTS, type CustomTheme } from "../customTheme";
import { resolveTheme, type ThemePreference } from "../theme";
import { SettingRow } from "../ui/SettingRow";
import { ChoiceRow } from "./ChoiceRow";
import { formatEventTime, languageWeekStart } from "../calendar/calendarDates";
import { setHolidayRegionShown, useHolidayRegions } from "../calendar/holidayPreferences";
import { setWeekStart, useWeekStart, WEEK_STARTS, type WeekStart } from "../calendar/weekStartPreference";
import {
  DAY_PANELS,
  DEFAULT_DURATIONS,
  DEFAULT_STARTS,
  OPTIONAL_HOLIDAYS,
  OUTSIDE_DAYS,
  reminderLabel,
  reminderMinutes,
  REMINDERS,
  WEEKEND_STYLES,
  setCalendarPreference,
  useCalendarPreferences,
} from "../calendar/calendarPreferences";
import { WORKSPACE_COLORS } from "../api/workspaces";
import { HOLIDAY_REGIONS, holidaysOfYear, type HolidayRegion } from "../calendar/holidays";
import { customPreviewStyle, MODE_OPTIONS, PALETTE_OPTIONS, themeName, ThemeSwatch } from "./themeOptions";
import { LayoutSection, TextSection } from "./TextLayoutSections";
import { BackgroundSection } from "./BackgroundSection";
import { Switch } from "../ui/Switch";
import { IntegrationsSection } from "./IntegrationsSection";
import { SyncSection } from "./SyncSection";
import { UpdateSettings } from "../updates/UpdateSettings";
import { IS_MOBILE, isNarrow, useNarrow } from "../platform";
// The MIT license requires its notice to ship with the app icon (see THIRD_PARTY_NOTICES.md).
import fluentEmojiLicense from "../../licenses/fluent-emoji.txt?raw";

type SectionId =
  | "language"
  | "appearance-theme"
  | "appearance-text"
  | "appearance-layout"
  | "calendar"
  | "background"
  | "sync"
  | "data"
  | "integrations"
  | "updates"
  | "about";

interface Section {
  id: SectionId;
  label: MessageKey;
  icon: ReactNode;
}

/** A page of the settings, or a group of subpages under one heading. */
type NavEntry = Section | { label: MessageKey; icon: ReactNode; children: Section[] };

/** Running in the background, AI assistants' settings and updates are desktop only. */
const DESKTOP_ONLY: ReadonlySet<SectionId> = new Set(["background", "integrations", "updates"]);

const ALL_NAV: NavEntry[] = [
  { id: "language", label: "language", icon: <GlobeIcon /> },
  {
    label: "appearance",
    icon: <PaletteIcon />,
    children: [
      { id: "appearance-theme", label: "theme", icon: <SunIcon /> },
      { id: "appearance-text", label: "appearanceText", icon: <TextIcon /> },
      { id: "appearance-layout", label: "appearanceLayout", icon: <DensityIcon /> },
    ],
  },
  { id: "calendar", label: "calendar", icon: <CalendarIcon /> },
  { id: "background", label: "backgroundSection", icon: <TrayIcon /> },
  { id: "sync", label: "syncSection", icon: <SyncIcon /> },
  { id: "integrations", label: "integrations", icon: <PlugIcon /> },
  { id: "data", label: "data", icon: <DatabaseIcon /> },
  { id: "updates", label: "updatesTitle", icon: <RefreshIcon /> },
  { id: "about", label: "about", icon: <InfoIcon /> },
];

const NAV = IS_MOBILE ? ALL_NAV.filter((entry) => !("id" in entry && DESKTOP_ONLY.has(entry.id))) : ALL_NAV;

/** Each page with the group it belongs to, if any. */
const SECTIONS: (Section & { parent?: MessageKey })[] = NAV.flatMap((entry) =>
  "children" in entry ? entry.children.map((child) => ({ ...child, parent: entry.label })) : [entry],
);

interface SettingsDialogProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  customTheme: CustomTheme;
  onCustomThemeChange: (theme: CustomTheme) => void;
  /** The current workspace's own theme, shown instead of `theme`; null if none. */
  workspaceTheme: ThemePreference | null;
  /** Makes the current workspace follow `theme` again. */
  onClearWorkspaceTheme: () => void;
  /** Name of the current workspace, used to describe what gets exported. */
  workspaceName: string;
  canExportAll: boolean;
  busy: boolean;
  onExportAll: () => void;
  onBackup: () => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
  onImportNotion: () => void;
  onImportObsidian: () => void;
  onStartTour: () => void;
  /** Opens a page, such as the quick notes' inbox, closing the settings. */
  onOpenPage: (id: number) => void;
  onClose: () => void;
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { onClose } = props;
  // On a narrow screen the settings open on the list of sections, and a
  // section replaces the list, with a way back to it. A wide one always shows
  // a section beside the list.
  const narrow = useNarrow();
  const [section, setSection] = useState<SectionId | null>(isNarrow() ? null : "language");

  useEffect(() => {
    if (!narrow) setSection((current) => current ?? "language");
  }, [narrow]);
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    appInfo()
      .then(setInfo)
      .catch((error: unknown) => console.error("Failed to load app info", error));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // On a narrow screen (where Escape is the back button) a section goes back to the list.
      if (narrow && section !== null) setSection(null);
      else onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [narrow, onClose, section]);

  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];

  return (
    <div className="modal-backdrop centered" onMouseDown={onClose}>
      <div
        className={section === null ? "settings-modal" : "settings-modal showing-section"}
        role="dialog"
        aria-modal="true"
        aria-label={t("settings")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <nav className="settings-nav" aria-label={t("settings")}>
          <div className="settings-nav-title">
            {t("settings")}
            {narrow && (
              <button
                type="button"
                className="icon-button"
                onClick={onClose}
                aria-label={t("dismiss")}
              >
                <CloseIcon />
              </button>
            )}
          </div>
          {NAV.map((entry) => {
            if (!("children" in entry)) {
              return <NavButton key={entry.id} item={entry} current={section} onSelect={setSection} />;
            }
            const open = entry.children.some((child) => child.id === section);
            return (
              <div key={entry.label} className="settings-nav-group">
                {/* The heading opens the group's first page. */}
                <button
                  type="button"
                  className={open ? "settings-nav-parent open" : "settings-nav-parent"}
                  aria-expanded={open}
                  onClick={() => setSection(entry.children[0].id)}
                >
                  {entry.icon}
                  <span>{t(entry.label)}</span>
                </button>
                <div className="settings-nav-children">
                  {entry.children.map((child) => (
                    <NavButton key={child.id} item={child} current={section} onSelect={setSection} />
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="settings-main">
          <header className="settings-header">
            {narrow && (
              <button
                type="button"
                className="icon-button settings-back"
                onClick={() => setSection(null)}
                aria-label={t("navBack")}
              >
                <ArrowLeftIcon />
              </button>
            )}
            <h2>
              {current.parent && (
                <span className="settings-header-parent">
                  {t(current.parent)}
                  <ChevronIcon expanded={false} />
                </span>
              )}
              {t(current.label)}
            </h2>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label={t("dismiss")}
              title={t("dismiss")}
            >
              <CloseIcon />
            </button>
          </header>

          <div className="settings-content">
            {section === "language" && <LanguageGroup />}
            {section === "appearance-theme" && <ThemeGroup {...props} />}
            {section === "appearance-text" && <TextSection />}
            {section === "appearance-layout" && <LayoutSection />}
            {section === "calendar" && <CalendarGroup />}
            {section === "background" && <BackgroundSection onOpenPage={props.onOpenPage} />}
            {section === "sync" && <SyncSection />}
            {section === "data" && <DataSection {...props} info={info} />}
            {section === "integrations" && <IntegrationsSection info={info} />}
            {section === "updates" && <UpdateSettings />}
            {section === "about" && <AboutSection info={info} onStartTour={props.onStartTour} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function NavButton(props: { item: Section; current: SectionId | null; onSelect: (id: SectionId) => void }) {
  const { item, current } = props;
  return (
    <button
      type="button"
      className={item.id === current ? "active" : undefined}
      aria-current={item.id === current ? "page" : undefined}
      onClick={() => props.onSelect(item.id)}
    >
      {item.icon}
      <span>{t(item.label)}</span>
    </button>
  );
}

/** Name of each language in that language, and a short code for its tile. */
const LANGUAGE_OPTIONS: Record<Language, { name: MessageKey; code: string }> = {
  "pt-BR": { name: "languageNamePtBR", code: "PT" },
  en: { name: "languageNameEn", code: "EN" },
};

/** One choice of the language list: a language, or following the system. */
function LanguageRow(props: {
  selected: boolean;
  tile: ReactNode;
  title: string;
  description?: string;
  lang?: string;
  onSelect: () => void;
}) {
  const { selected } = props;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      lang={props.lang}
      className={selected ? "setting-row choice-row selected" : "setting-row choice-row"}
      onClick={props.onSelect}
    >
      <span className="icon-tile language-code">{props.tile}</span>
      <span className="setting-row-text">
        <span className="setting-row-title">{props.title}</span>
        {props.description && <span className="settings-description">{props.description}</span>}
      </span>
      {selected && (
        <span className="choice-check">
          <CheckIcon />
        </span>
      )}
    </button>
  );
}

function LanguageGroup() {
  const preference = useLanguagePreference();
  return (
    <>
      <section className="settings-group">
        <h3>{t("languageChoiceTitle")}</h3>
        <p className="settings-description">{t("languageDescription")}</p>
        <div className="setting-rows language-options" role="radiogroup" aria-label={t("language")}>
          <LanguageRow
            selected={preference === "system"}
            tile={<MonitorIcon />}
            title={t("languageSystem")}
            description={format("languageSystemDescription", {
              language: t(LANGUAGE_OPTIONS[systemLanguage()].name),
            })}
            onSelect={() => setLanguage("system")}
          />
          {LANGUAGES.map((option) => (
            <LanguageRow
              key={option}
              selected={preference === option}
              tile={LANGUAGE_OPTIONS[option].code}
              title={t(LANGUAGE_OPTIONS[option].name)}
              lang={option}
              onSelect={() => setLanguage(option)}
            />
          ))}
        </div>
      </section>

      <DateFormatsGroup />

      <section className="settings-group">
        <h3>{t("moreLanguagesTitle")}</h3>
        <div className="storage-card">
          <GlobeIcon />
          <p className="settings-description">{t("moreLanguagesDescription")}</p>
        </div>
      </section>
    </>
  );
}

/** A choice among formats, each shown by how it writes a sample date. */
function FormatSelect<V extends string>(props: {
  label: string;
  value: V;
  options: readonly V[];
  /** Marked "(default)"; leave out when the labels already say it. */
  defaultValue?: V;
  sample: (value: V) => string;
  onChange: (value: V) => void;
}) {
  return (
    <span className="select">
      <select
        aria-label={props.label}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value as V)}
      >
        {props.options.map((option) => (
          <option key={option} value={option}>
            {option === props.defaultValue
              ? format("formatDefaultOption", { sample: props.sample(option) })
              : props.sample(option)}
          </option>
        ))}
      </select>
      <ChevronIcon expanded />
    </span>
  );
}

const HOUR_CYCLE_LABELS: Record<DateFormats["hourCycle"], MessageKey> = {
  auto: "hourCycleAuto",
  h23: "hourCycle24",
  h12: "hourCycle12",
};

/** How each place in the app writes dates, and 24 or 12 hours for every time. */
function DateFormatsGroup() {
  // Re-render the samples when the language changes too.
  useLanguage();
  const formats = useDateFormats();
  // An afternoon time, so the 24 and 12 hour samples differ.
  const sample = new Date();
  sample.setHours(14, 30, 0, 0);
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  const rows: { icon: ReactNode; label: MessageKey; select: ReactNode }[] = [
    {
      icon: <FileTextIcon />,
      label: "formatTemplateDate",
      select: (
        <FormatSelect
          label={t("formatTemplateDate")}
          value={formats.template}
          options={TEMPLATE_DATE_FORMATS}
          defaultValue="long"
          sample={(template) => formatTemplateDate(sample, { template })}
          onChange={(value) => setDateFormat("template", value)}
        />
      ),
    },
    {
      icon: <TrashIcon />,
      label: "formatTrashDate",
      select: (
        <FormatSelect
          label={t("formatTrashDate")}
          value={formats.trash}
          options={TRASH_DATE_FORMATS}
          defaultValue="short"
          sample={(trash) => formatTrashDate(sample, { trash })}
          onChange={(value) => setDateFormat("trash", value)}
        />
      ),
    },
    {
      icon: <HomeIcon />,
      label: "formatRecentTime",
      select: (
        <FormatSelect
          label={t("formatRecentTime")}
          value={formats.recent}
          options={RECENT_TIME_FORMATS}
          defaultValue="relative"
          sample={(recent) => formatRecentTime(recent === "relative" ? fiveMinutesAgo : sample, { recent })}
          onChange={(value) => setDateFormat("recent", value)}
        />
      ),
    },
    {
      icon: <ClockIcon />,
      label: "formatHourCycle",
      select: (
        <FormatSelect
          label={t("formatHourCycle")}
          value={formats.hourCycle}
          options={HOUR_CYCLES}
          sample={(hourCycle) =>
            format(HOUR_CYCLE_LABELS[hourCycle], { time: formatTime(sample, { hourCycle }) })
          }
          onChange={(value) => setDateFormat("hourCycle", value)}
        />
      ),
    },
  ];
  return (
    <section className="settings-group">
      <h3>{t("formatsTitle")}</h3>
      <p className="settings-description">{t("formatsDescription")}</p>
      <div className="setting-rows">
        {rows.map((row) => (
          <div key={row.label} className="setting-row">
            <span className="icon-tile">{row.icon}</span>
            <div className="setting-row-text setting-row-title">{t(row.label)}</div>
            <div className="setting-row-action">{row.select}</div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="button settings-group-reset"
        onClick={resetDateFormats}
        disabled={isDefaultDateFormats(formats)}
      >
        <RestoreIcon />
        {t("formatsReset")}
      </button>
    </section>
  );
}

const CUSTOM_COLORS: {
  key: "background" | "sidebar" | "text" | "accent";
  label: MessageKey;
  description: MessageKey;
}[] = [
  { key: "background", label: "customColorBackground", description: "customColorBackgroundDescription" },
  { key: "sidebar", label: "customColorSidebar", description: "customColorSidebarDescription" },
  { key: "text", label: "customColorText", description: "customColorTextDescription" },
  { key: "accent", label: "customColorAccent", description: "customColorAccentDescription" },
];

/** Base scheme and colors of the custom theme; changes apply as they are made. */
function CustomThemeEditor({
  theme,
  onChange,
}: {
  theme: CustomTheme;
  onChange: (theme: CustomTheme) => void;
}) {
  return (
    <div className="custom-theme">
      <div className="setting-rows">
        <SettingRow
          icon={theme.base === "dark" ? <MoonIcon /> : <SunIcon />}
          title={t("customBase")}
          description={t("customBaseDescription")}
          action={
            <div className="segmented" role="radiogroup" aria-label={t("customBase")}>
              {(["light", "dark"] as const).map((base) => (
                <button
                  key={base}
                  type="button"
                  role="radio"
                  aria-checked={theme.base === base}
                  className={theme.base === base ? "selected" : undefined}
                  // A new base starts from its own colors and keeps the accent.
                  onClick={() =>
                    base !== theme.base &&
                    onChange({ ...CUSTOM_THEME_DEFAULTS[base], accent: theme.accent })
                  }
                >
                  {t(base === "light" ? "themeLight" : "themeDark")}
                </button>
              ))}
            </div>
          }
        />
        {CUSTOM_COLORS.map((color) => (
          <SettingRow
            key={color.key}
            icon={<span className="color-dot" style={{ background: theme[color.key] }} />}
            title={t(color.label)}
            description={t(color.description)}
            action={
              <input
                type="color"
                className="color-input"
                value={theme[color.key]}
                aria-label={t(color.label)}
                onChange={(event) => onChange({ ...theme, [color.key]: event.target.value })}
              />
            }
          />
        ))}
      </div>
      <button
        type="button"
        className="button custom-theme-reset"
        onClick={() => onChange({ ...CUSTOM_THEME_DEFAULTS[theme.base] })}
      >
        <RestoreIcon />
        {t("customReset")}
      </button>
    </div>
  );
}

function baseLabel(theme: ThemePreference): string {
  return t(resolveTheme(theme) === "dark" ? "themeDark" : "themeLight");
}

function ThemeGroup(props: SettingsDialogProps) {
  const { theme, onThemeChange, customTheme, onCustomThemeChange, workspaceTheme } = props;
  return (
    <>
      {workspaceTheme && (
        <section className="settings-group">
          <div className="setting-rows">
            <SettingRow
              icon={<PaletteIcon />}
              title={t("workspaceThemeNoteTitle")}
              description={format("workspaceThemeNoteDescription", {
                workspace: props.workspaceName,
                theme: themeName(workspaceTheme),
              })}
              action={
                <button type="button" className="button" onClick={props.onClearWorkspaceTheme}>
                  {t("useAppTheme")}
                </button>
              }
            />
          </div>
        </section>
      )}
      <section className="settings-group">
        <h3>{t("themeModeTitle")}</h3>
        <p className="settings-description">{t("themeDescription")}</p>
        <div className="setting-rows" role="radiogroup" aria-label={t("themeModeTitle")}>
          {MODE_OPTIONS.map((option) => (
            <ChoiceRow
              key={option.value}
              selected={theme === option.value}
              tile={<ThemeSwatch theme={option.value} />}
              label={t(option.label)}
              onSelect={() => onThemeChange(option.value)}
            />
          ))}
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("palettesTitle")}</h3>
        <p className="settings-description">{t("palettesDescription")}</p>
        <div className="setting-rows" role="radiogroup" aria-label={t("palettesTitle")}>
          {PALETTE_OPTIONS.map((option) => (
            <ChoiceRow
              key={option.value}
              selected={theme === option.value}
              tile={<ThemeSwatch theme={option.value} />}
              label={t(option.label)}
              description={baseLabel(option.value)}
              onSelect={() => onThemeChange(option.value)}
            />
          ))}
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("customThemeTitle")}</h3>
        <p className="settings-description">{t("customThemeDescription")}</p>
        <div className="setting-rows" role="radiogroup" aria-label={t("customThemeTitle")}>
          <ChoiceRow
            selected={theme === "custom"}
            tile={<ThemeSwatch theme="custom" style={customPreviewStyle(customTheme)} />}
            label={t("themeCustom")}
            description={t(customTheme.base === "dark" ? "themeDark" : "themeLight")}
            onSelect={() => onThemeChange("custom")}
          />
        </div>
        {theme === "custom" && (
          <CustomThemeEditor theme={customTheme} onChange={onCustomThemeChange} />
        )}
      </section>
    </>
  );
}

/** How many holidays a place has this year, for its row. */
function holidaysSummary(region: HolidayRegion): string {
  const year = new Date().getFullYear();
  const holidays = holidaysOfYear(region, year);
  // By name: Carnival takes two days in Brazil but is one holiday.
  const count = (optional: boolean) =>
    new Set(holidays.filter((holiday) => holiday.optional === optional).map((holiday) => holiday.name)).size;
  const values = { count: String(count(false)), optional: String(count(true)), year: String(year) };
  const optional = count(true);
  const key = optional === 0 ? "holidaysCount" : optional === 1 ? "holidaysCountOneOptional" : "holidaysCountOptional";
  return format(key, values);
}

/** A weekday's name in the app's language, 0 being Sunday. */
function weekdayName(day: number): string {
  // 2023-01-01 was a Sunday.
  const name = new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(new Date(2023, 0, 1 + day));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function CalendarGroup() {
  // Re-render the weekday names when the language changes.
  useLanguage();
  const weekStart = useWeekStart();
  return (
    <>
      <section className="settings-group">
        <h3>{t("calendarWeekTitle")}</h3>
        <div className="setting-rows">
          <SettingRow
            icon={<CalendarIcon />}
            title={t("weekStartTitle")}
            description={t("weekStartDescription")}
            action={
              <span className="select">
                <select
                  aria-label={t("weekStartTitle")}
                  value={String(weekStart)}
                  onChange={(event) => {
                    const value = event.target.value;
                    setWeekStart(value === "auto" ? "auto" : (Number(value) as WeekStart));
                  }}
                >
                  {WEEK_STARTS.map((option) => (
                    <option key={option} value={String(option)}>
                      {option === "auto"
                        ? format("weekStartAuto", { day: weekdayName(languageWeekStart()) })
                        : weekdayName(option)}
                    </option>
                  ))}
                </select>
                <ChevronIcon expanded />
              </span>
            }
          />
        </div>
      </section>
      <CalendarViewGroup />
      <NewEventsGroup />
      <HolidaysGroup />
    </>
  );
}

/** A settings row whose action is a select among `options`. */
function SelectRow<T extends string>({
  icon,
  title,
  description,
  value,
  options,
  label,
  onChange,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  value: T;
  options: readonly T[];
  label: (option: T) => string;
  onChange: (value: T) => void;
}) {
  return (
    <SettingRow
      icon={icon}
      title={title}
      description={description}
      action={
        <span className="select">
          <select aria-label={title} value={value} onChange={(event) => onChange(event.target.value as T)}>
            {options.map((option) => (
              <option key={option} value={option}>
                {label(option)}
              </option>
            ))}
          </select>
          <ChevronIcon expanded />
        </span>
      }
    />
  );
}

function CalendarViewGroup() {
  const preferences = useCalendarPreferences();
  return (
    <section className="settings-group">
      <h3>{t("calendarViewTitle")}</h3>
      <div className="setting-rows">
        <SettingRow
          icon={<HashIcon />}
          title={t("calendarWeekNumbersTitle")}
          description={t("calendarWeekNumbersDescription")}
          action={
            <Switch
              label={t("calendarWeekNumbersTitle")}
              checked={preferences.weekNumbers}
              onChange={(checked) => setCalendarPreference("weekNumbers", checked)}
            />
          }
        />
        <SelectRow
          icon={<CalendarIcon />}
          title={t("calendarWeekendsTitle")}
          description={t("calendarWeekendsDescription")}
          value={preferences.weekends}
          options={WEEKEND_STYLES}
          label={(option) => t(`calendarWeekends_${option}`)}
          onChange={(value) => setCalendarPreference("weekends", value)}
        />
        <SelectRow
          icon={<CalendarIcon />}
          title={t("calendarOutsideDaysTitle")}
          description={t("calendarOutsideDaysDescription")}
          value={preferences.outsideDays}
          options={OUTSIDE_DAYS}
          label={(option) => t(`calendarOutsideDays_${option}`)}
          onChange={(value) => setCalendarPreference("outsideDays", value)}
        />
        <SelectRow
          icon={<PanelLeftIcon />}
          title={t("calendarDayPanelTitle")}
          description={t("calendarDayPanelDescription")}
          value={preferences.dayPanel}
          options={DAY_PANELS}
          label={(option) => t(`calendarDayPanel_${option}`)}
          onChange={(value) => setCalendarPreference("dayPanel", value)}
        />
      </div>
    </section>
  );
}

function NewEventsGroup() {
  const preferences = useCalendarPreferences();
  const color = preferences.defaultColor;
  return (
    <section className="settings-group">
      <h3>{t("calendarNewEventsTitle")}</h3>
      <div className="setting-rows">
        <SelectRow
          icon={<ClockIcon />}
          title={t("calendarDefaultDurationTitle")}
          description={t("calendarDefaultDurationDescription")}
          value={preferences.defaultDuration}
          options={DEFAULT_DURATIONS}
          label={(option) => t(`calendarDuration_${option}`)}
          onChange={(value) => setCalendarPreference("defaultDuration", value)}
        />
        <SelectRow
          icon={<CalendarIcon />}
          title={t("calendarDefaultStartTitle")}
          description={t("calendarDefaultStartDescription")}
          value={preferences.defaultStart}
          options={DEFAULT_STARTS}
          label={(option) =>
            option === "morning" ? format("calendarStart_morning", { time: formatEventTime("09:00") }) : t("calendarStart_nextHour")
          }
          onChange={(value) => setCalendarPreference("defaultStart", value)}
        />
        <SelectRow
          icon={<BellIcon />}
          title={t("calendarDefaultReminderTitle")}
          description={t("calendarDefaultReminderDescription")}
          value={preferences.defaultReminder}
          options={REMINDERS}
          label={(option) => reminderLabel(reminderMinutes(option))}
          onChange={(value) => setCalendarPreference("defaultReminder", value)}
        />
        <div className="setting-row setting-row-stacked">
          <span className="icon-tile">
            <PaletteIcon />
          </span>
          <div className="setting-row-text">
            <div className="setting-row-title" id="calendar-default-color">
              {t("calendarDefaultColorTitle")}
            </div>
            <div className="settings-description">{t("calendarDefaultColorDescription")}</div>
            <div className="color-swatches" role="radiogroup" aria-labelledby="calendar-default-color">
              <button
                type="button"
                role="radio"
                aria-checked={color === null}
                aria-label={t("eventColorDefault")}
                title={t("eventColorDefault")}
                className="color-swatch"
                style={{ background: "var(--accent)", color: "var(--accent-contrast)" }}
                onClick={() => setCalendarPreference("defaultColor", null)}
              >
                {color === null && <CheckIcon />}
              </button>
              {Object.entries(WORKSPACE_COLORS).map(([key, value]) => {
                const name = t(`color_${key}` as MessageKey);
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={key === color}
                    aria-label={name}
                    title={name}
                    className="color-swatch"
                    style={{ background: value }}
                    onClick={() => setCalendarPreference("defaultColor", key)}
                  >
                    {key === color && <CheckIcon />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function HolidaysGroup() {
  const regions = useHolidayRegions();
  const preferences = useCalendarPreferences();
  return (
    <section className="settings-group">
      <h3>{t("holidaysTitle")}</h3>
      <p className="settings-description">{t("holidaysDescription")}</p>
      <div className="setting-rows" role="group" aria-label={t("holidaysTitle")}>
        {HOLIDAY_REGIONS.map((option) => {
          const shown = regions.includes(option);
          return (
            <ChoiceRow
              key={option}
              multiple
              selected={shown}
              tile={<span className="icon-tile region-tile">{option}</span>}
              label={t(`region_${option}`)}
              description={holidaysSummary(option)}
              onSelect={() => setHolidayRegionShown(option, !shown)}
            />
          );
        })}
      </div>
      <div className="setting-rows">
        <SelectRow
          icon={<CalendarIcon />}
          title={t("calendarOptionalHolidaysTitle")}
          description={t("calendarOptionalHolidaysDescription")}
          value={preferences.optionalHolidays}
          options={OPTIONAL_HOLIDAYS}
          label={(option) => t(`calendarOptionalHolidays_${option}`)}
          onChange={(value) => setCalendarPreference("optionalHolidays", value)}
        />
        <SettingRow
          icon={<HomeIcon />}
          title={t("calendarWidgetHolidaysTitle")}
          description={t("calendarWidgetHolidaysDescription")}
          action={
            <Switch
              label={t("calendarWidgetHolidaysTitle")}
              checked={preferences.widgetHolidays}
              onChange={(checked) => setCalendarPreference("widgetHolidays", checked)}
            />
          }
        />
      </div>
    </section>
  );
}

function DataSection(props: SettingsDialogProps & { info: AppInfo | null }) {
  const { workspaceName, canExportAll, busy, onExportAll, onBackup, info } = props;
  const { onImportFiles, onImportFolder, onImportNotion, onImportObsidian } = props;
  return (
    <>
      <section className="settings-group">
        <h3>{t("dataActions")}</h3>
        <div className="setting-rows">
          {/* Exporting, the scheduled backup and two of the imports work on a
              folder, which a phone's app cannot be given. */}
          {!IS_MOBILE && (
            <SettingRow
              icon={<DownloadIcon />}
              title={t("exportAll")}
              description={format("exportAllDescription", { workspace: workspaceName })}
              action={
                <button
                  type="button"
                  className="button"
                  onClick={onExportAll}
                  disabled={busy || !canExportAll}
                >
                  <DownloadIcon />
                  {t("export")}
                </button>
              }
            />
          )}
          <SettingRow
            icon={<DatabaseIcon />}
            title={t("backup")}
            description={t(IS_MOBILE ? "backupDescriptionMobile" : "backupDescription")}
            action={
              <button type="button" className="button" onClick={onBackup} disabled={busy}>
                <DatabaseIcon />
                {t("backupAction")}
              </button>
            }
          />
        </div>
      </section>

      {!IS_MOBILE && <AutoBackupGroup />}

      <section className="settings-group">
        <h3>{t("importTitle")}</h3>
        <div className="setting-rows">
          <SettingRow
            icon={<UploadIcon />}
            title={t("importFiles")}
            description={t("importFilesDescription")}
            action={
              <button type="button" className="button" onClick={onImportFiles} disabled={busy}>
                <UploadIcon />
                {t("importAction")}
              </button>
            }
          />
          {!IS_MOBILE && (
            <SettingRow
              icon={<FolderIcon />}
              title={t("importFolder")}
              description={t("importFolderDescription")}
              action={
                <button type="button" className="button" onClick={onImportFolder} disabled={busy}>
                  <FolderIcon />
                  {t("importAction")}
                </button>
              }
            />
          )}
          <SettingRow
            icon={<ArchiveIcon />}
            title={t("importNotion")}
            description={t("importNotionDescription")}
            action={
              <button type="button" className="button" onClick={onImportNotion} disabled={busy}>
                <ArchiveIcon />
                {t("importAction")}
              </button>
            }
          />
          {!IS_MOBILE && (
            <SettingRow
              icon={<NotebookIcon />}
              title={t("importObsidian")}
              description={t("importObsidianDescription")}
              action={
                <button type="button" className="button" onClick={onImportObsidian} disabled={busy}>
                  <NotebookIcon />
                  {t("importAction")}
                </button>
              }
            />
          )}
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("storage")}</h3>
        <div className="storage-card">
          <LockIcon />
          <div>
            <div className="setting-row-title">{t(IS_MOBILE ? "storageTitleMobile" : "storageTitle")}</div>
            <p className="settings-description">{t(IS_MOBILE ? "storageDescriptionMobile" : "storageDescription")}</p>
            {/* A phone's app folder is shut to the person, so its path is no help. */}
            {!IS_MOBILE && info?.databasePath && (
              <code className="storage-path" title={info.databasePath}>
                {info.databasePath}
              </code>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

/** How many scheduled copies the folder can keep, in the menu. */
const KEEP_OPTIONS = ["3", "5", "10", "20", "30"];

/** Settings › Data › Automatic backup: folder, frequency, copies kept and the last run. */
function AutoBackupGroup() {
  const [state, setState] = useState<AutoBackup | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAutoBackup()
      .then(setState)
      .catch((err: unknown) => console.error("Failed to load the backup settings", err));
    const unlisten = onAutoBackup(setState);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  if (!state) return null;

  const update = (changes: Partial<Pick<AutoBackup, "enabled" | "frequency" | "keep">>) => {
    const next = { ...state, ...changes };
    setError(null);
    setAutoBackup(next.enabled, next.frequency, next.keep)
      .then(setState)
      .catch((err: unknown) => setError(translateError(err)));
  };

  const chooseFolder = () => {
    setError(null);
    chooseAutoBackupFolder(t("autoBackupFolderDialogTitle"))
      .then((next) => next && setState(next))
      .catch((err: unknown) => setError(translateError(err)));
  };

  const runNow = () => {
    setRunning(true);
    setError(null);
    runAutoBackup()
      .then(setState)
      // The error is recorded too: reload to show it with its time.
      .catch(() => getAutoBackup().then(setState))
      .finally(() => setRunning(false));
  };

  const keepOptions = KEEP_OPTIONS.includes(String(state.keep))
    ? KEEP_OPTIONS
    : [...KEEP_OPTIONS, String(state.keep)].sort((a, b) => Number(a) - Number(b));

  const failed = state.lastError !== null && state.lastAttemptAt !== null;
  const status = failed
    ? format("autoBackupFailed", {
        time: formatTrashDate(new Date(state.lastAttemptAt! * 1000)),
        reason: translateError(state.lastError),
      })
    : state.lastBackupAt !== null
      ? format("autoBackupLastDone", { time: formatTrashDate(new Date(state.lastBackupAt * 1000)) })
      : state.enabled
        ? t("autoBackupSoon")
        : t("autoBackupNever");

  return (
    <section className="settings-group">
      <h3>{t("autoBackupTitle")}</h3>
      <div className="setting-rows">
        <SettingRow
          icon={<ClockIcon />}
          title={t("autoBackupEnable")}
          description={t("autoBackupDescription")}
          action={
            state.folder ? (
              <Switch
                label={t("autoBackupEnable")}
                checked={state.enabled}
                onChange={(enabled) => update({ enabled })}
              />
            ) : (
              <button type="button" className="button" onClick={chooseFolder}>
                <FolderIcon />
                {t("autoBackupChooseFolder")}
              </button>
            )
          }
        />
        {state.folder && (
          <>
            <SettingRow
              icon={<FolderIcon />}
              title={t("autoBackupFolder")}
              description={state.folder}
              action={
                <button type="button" className="button" onClick={chooseFolder}>
                  <FolderIcon />
                  {t("autoBackupChangeFolder")}
                </button>
              }
            />
            <SelectRow
              icon={<CalendarIcon />}
              title={t("autoBackupFrequency")}
              description={t("autoBackupFrequencyDescription")}
              value={state.frequency}
              options={BACKUP_FREQUENCIES}
              label={(option) => t(`autoBackupFrequency_${option}`)}
              onChange={(frequency) => update({ frequency })}
            />
            <SelectRow
              icon={<CopyIcon />}
              title={t("autoBackupKeep")}
              description={t("autoBackupKeepDescription")}
              value={String(state.keep)}
              options={keepOptions}
              label={(option) => format("autoBackupKeepCount", { count: option })}
              onChange={(keep) => update({ keep: Number(keep) })}
            />
            <SettingRow
              icon={failed ? <AlertIcon /> : <DatabaseIcon />}
              title={t("autoBackupStatus")}
              description={status}
              action={
                <button type="button" className="button" onClick={runNow} disabled={running}>
                  <RefreshIcon />
                  {running ? t("autoBackupRunning") : t("autoBackupRunNow")}
                </button>
              }
            />
          </>
        )}
      </div>
      {error && <p className="settings-error">{error}</p>}
    </section>
  );
}

function AboutSection({ info, onStartTour }: { info: AppInfo | null; onStartTour: () => void }) {
  const facts: MessageKey[] = ["aboutLocal", "aboutNoAccount", "aboutNoTelemetry", "aboutOpenSource"];
  return (
    <section className="settings-group about">
      <div className="about-name">{t("appName")}</div>
      {info && <div className="about-version">{format("aboutVersion", { version: info.version })}</div>}
      <p className="settings-description">{t("aboutDescription")}</p>
      <ul className="about-facts">
        {facts.map((fact) => (
          <li key={fact}>
            <CheckIcon />
            {t(fact)}
          </li>
        ))}
      </ul>
      <div className="setting-rows about-tour">
        <SettingRow
          icon={<MapIcon />}
          title={t("tourRestartTitle")}
          description={t("tourRestartDescription")}
          action={
            <button type="button" className="button" onClick={onStartTour}>
              <MapIcon />
              {t("tourRestartAction")}
            </button>
          }
        />
      </div>
      <details className="about-credits">
        <summary>{t("aboutCredits")}</summary>
        <p className="settings-description">{t("aboutIconCredit")}</p>
        <pre>{fluentEmojiLicense}</pre>
      </details>
    </section>
  );
}
