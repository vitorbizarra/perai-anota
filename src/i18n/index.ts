import { ptBR, type MessageKey } from "./pt-BR";

export type { MessageKey };

export function t(key: MessageKey): string {
  return ptBR[key];
}

/** Translates `key` and replaces `{name}` placeholders with `values[name]`. */
export function format(key: MessageKey, values: Record<string, string>): string {
  return t(key).replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

/** Locale used to format dates and numbers in the UI. */
export const LOCALE = "pt-BR";
