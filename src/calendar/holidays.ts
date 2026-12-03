// National holidays, worked out in the app, with no internet: fixed dates,
// dates counted from Easter, and weekdays of a month ("the third Monday of
// January"). Each place's list says where its rules come from. Several
// places can be shown at once (living in Brazil, working for the US).

import { getLanguage } from "../i18n";
import { addDays, parseIsoDate, toIsoDate } from "./calendarDates";

/** Places whose holidays the calendar can show. */
export type HolidayRegion = "BR" | "US";

export const HOLIDAY_REGIONS: readonly HolidayRegion[] = ["BR", "US"];

export interface Holiday {
  region: HolidayRegion;
  /** YYYY-MM-DD. */
  date: string;
  name: string;
  /** An optional day off (ponto facultativo), not a holiday by law. */
  optional: boolean;
}

interface Names {
  pt: string;
  en: string;
}

type When =
  | { fixed: [month: number, day: number] }
  /** Days after Easter Sunday (negative: before). */
  | { easter: number }
  /** The nth weekday (0 Sunday … 6 Saturday) of a month; -1 is the last. */
  | { nth: [month: number, weekday: number, n: number] };

interface Rule {
  when: When;
  names: Names;
  optional?: boolean;
  /** First year it applies. */
  since?: number;
}

const fixed = (month: number, day: number): When => ({ fixed: [month, day] });
const easter = (offset: number): When => ({ easter: offset });
const nth = (month: number, weekday: number, n: number): When => ({ nth: [month, weekday, n] });

const MONDAY = 1;
const THURSDAY = 4;

/**
 * Brazil: national holidays (Lei 662/1949, Lei 6.802/1980, Lei 14.759/2023)
 * and the federal government's usual optional days off.
 */
const BRAZIL: Rule[] = [
  { when: fixed(1, 1), names: { pt: "Confraternização Universal", en: "New Year's Day" } },
  { when: easter(-48), names: { pt: "Carnaval", en: "Carnival" }, optional: true },
  { when: easter(-47), names: { pt: "Carnaval", en: "Carnival" }, optional: true },
  { when: easter(-46), names: { pt: "Quarta-feira de Cinzas", en: "Ash Wednesday" }, optional: true },
  { when: easter(-2), names: { pt: "Sexta-feira Santa", en: "Good Friday" } },
  { when: fixed(4, 21), names: { pt: "Tiradentes", en: "Tiradentes Day" } },
  { when: fixed(5, 1), names: { pt: "Dia do Trabalho", en: "Labour Day" } },
  { when: easter(60), names: { pt: "Corpus Christi", en: "Corpus Christi" }, optional: true },
  { when: fixed(9, 7), names: { pt: "Independência do Brasil", en: "Independence Day" } },
  { when: fixed(10, 12), names: { pt: "Nossa Senhora Aparecida", en: "Our Lady of Aparecida" } },
  { when: fixed(11, 2), names: { pt: "Finados", en: "All Souls' Day" } },
  { when: fixed(11, 15), names: { pt: "Proclamação da República", en: "Republic Day" } },
  {
    when: fixed(11, 20),
    names: { pt: "Dia Nacional de Zumbi e da Consciência Negra", en: "Black Consciousness Day" },
    since: 2024,
  },
  { when: fixed(12, 25), names: { pt: "Natal", en: "Christmas" } },
];

/**
 * United States: federal holidays (5 U.S.C. 6103), on their own dates; the
 * weekday they are observed on when they fall on a weekend is not shown.
 */
const UNITED_STATES: Rule[] = [
  { when: fixed(1, 1), names: { pt: "Ano-Novo", en: "New Year's Day" } },
  {
    when: nth(1, MONDAY, 3),
    names: { pt: "Dia de Martin Luther King Jr.", en: "Martin Luther King Jr. Day" },
    since: 1986,
  },
  { when: nth(2, MONDAY, 3), names: { pt: "Aniversário de Washington", en: "Washington's Birthday" } },
  { when: nth(5, MONDAY, -1), names: { pt: "Memorial Day", en: "Memorial Day" } },
  { when: fixed(6, 19), names: { pt: "Juneteenth", en: "Juneteenth" }, since: 2021 },
  { when: fixed(7, 4), names: { pt: "Dia da Independência", en: "Independence Day" } },
  { when: nth(9, MONDAY, 1), names: { pt: "Dia do Trabalho", en: "Labor Day" } },
  { when: nth(10, MONDAY, 2), names: { pt: "Dia de Colombo", en: "Columbus Day" } },
  { when: fixed(11, 11), names: { pt: "Dia dos Veteranos", en: "Veterans Day" } },
  { when: nth(11, THURSDAY, 4), names: { pt: "Dia de Ação de Graças", en: "Thanksgiving Day" } },
  { when: fixed(12, 25), names: { pt: "Natal", en: "Christmas Day" } },
];

const RULES: Record<HolidayRegion, Rule[]> = { BR: BRAZIL, US: UNITED_STATES };

const pad = (value: number) => String(value).padStart(2, "0");

/** Easter Sunday of a year (Gregorian calendar; the Meeus/Jones/Butcher algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = new Date(year, month - 1, 1);
    const offset = (weekday - first.getDay() + 7) % 7;
    return toIsoDate(new Date(year, month - 1, 1 + offset + (n - 1) * 7));
  }
  const last = new Date(year, month, 0);
  const offset = (last.getDay() - weekday + 7) % 7;
  return toIsoDate(new Date(year, month - 1, last.getDate() - offset));
}

function dateOf(when: When, year: number): string {
  if ("fixed" in when) return `${year}-${pad(when.fixed[0])}-${pad(when.fixed[1])}`;
  if ("easter" in when) return addDays(easterSunday(year), when.easter);
  return nthWeekday(year, ...when.nth);
}

/** A place's holidays in a year, in date order, named in the app's language. */
export function holidaysOfYear(region: HolidayRegion, year: number): Holiday[] {
  const language = getLanguage() === "pt-BR" ? "pt" : "en";
  return RULES[region]
    .filter((rule) => rule.since === undefined || year >= rule.since)
    .map((rule) => ({ region, date: dateOf(rule.when, year), name: rule.names[language], optional: !!rule.optional }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Each day from `from` to `to` (YYYY-MM-DD, inclusive) that has holidays
 * in any of the places, listed in the places' order.
 */
export function holidaysBetween(
  regions: readonly HolidayRegion[],
  from: string,
  to: string,
): Map<string, Holiday[]> {
  const byDay = new Map<string, Holiday[]>();
  const years: number[] = [];
  for (let year = parseIsoDate(from).getFullYear(); year <= parseIsoDate(to).getFullYear(); year++) years.push(year);
  for (const holiday of regions.flatMap((region) => years.flatMap((year) => holidaysOfYear(region, year)))) {
    if (holiday.date < from || holiday.date > to) continue;
    const list = byDay.get(holiday.date);
    if (list) list.push(holiday);
    else byDay.set(holiday.date, [holiday]);
  }
  return byDay;
}
