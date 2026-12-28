// Reads the dates and times people type, in the order the UI language writes
// them. Values are the ones the events store: YYYY-MM-DD and HH:MM.

import { locale } from "../i18n";

type DatePart = "day" | "month" | "year";

const pad = (value: number) => String(value).padStart(2, "0");

/** The order the language writes a short date in. */
function dateOrder(): DatePart[] {
  return new Intl.DateTimeFormat(locale(), { day: "2-digit", month: "2-digit", year: "numeric" })
    .formatToParts(new Date(2000, 0, 1))
    .map((part) => part.type)
    .filter((type): type is DatePart => type === "day" || type === "month" || type === "year");
}

/**
 * A typed date: "28/12/2026", "28/12/26", "28/12" (this year), "28122026" or
 * "2026-12-28". Null when it is no date. `complete` only takes the ones with
 * the four digits of the year, which more typing would not change.
 */
export function parseTypedDate(text: string, complete = false): string | null {
  let numbers: string[] = text.match(/\d+/g) ?? [];
  if (/[^\d\s./-]/.test(text)) return null;
  let order: DatePart[] = numbers[0]?.length === 4 && numbers.length === 3 ? ["year", "month", "day"] : dateOrder();
  if (numbers.length === 1 && numbers[0].length === 8) {
    let rest = numbers[0];
    numbers = order.map((part) => {
      const length = part === "year" ? 4 : 2;
      const piece = rest.slice(0, length);
      rest = rest.slice(length);
      return piece;
    });
  } else if (numbers.length === 2) {
    order = order.filter((part) => part !== "year");
  }
  if (numbers.length !== order.length) return null;

  const typed = (part: DatePart) => numbers[order.indexOf(part)];
  const yearText = order.includes("year") ? typed("year") : null;
  if (complete && yearText?.length !== 4) return null;
  if (yearText !== null && yearText.length !== 4 && yearText.length !== 2) return null;
  const year =
    yearText === null ? new Date().getFullYear() : yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  const month = Number(typed("month"));
  const day = Number(typed("day"));
  const date = new Date(year, month - 1, day);
  // The 31st of a shorter month would roll over to the next one.
  if (year < 1000 || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** A typed time: "14:30", "1430", "14h30", "9", "2:30 pm" or "2pm". Null when it is no time. */
export function parseTypedTime(text: string): string | null {
  const match = /^\s*(\d{1,2})(?:\s*[:h.]\s*(\d{2})?|(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?\s*$/i.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? match[3] ?? 0);
  const half = match[4]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half === "p" ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`;
}
