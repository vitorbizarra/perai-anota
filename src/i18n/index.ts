import { useSyncExternalStore } from "react";

import { en } from "./en";
import { ptBR, type MessageKey } from "./pt-BR";

export type { MessageKey };

/** Supported UI languages; each id is also its BCP 47 locale tag. */
export type Language = "pt-BR" | "en";
export const LANGUAGES: readonly Language[] = ["pt-BR", "en"];

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { "pt-BR": ptBR, en };
const STORAGE_KEY = "perai-anota.language";

/** The saved language, or the system's when none was chosen yet. */
function initialLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "pt-BR" || stored === "en") return stored;
  return navigator.language.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

let current: Language = initialLanguage();
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return current;
}

/** Changes the UI language, remembers it and re-renders subscribed components. */
export function setLanguage(language: Language): void {
  if (language === current) return;
  current = language;
  localStorage.setItem(STORAGE_KEY, language);
  document.documentElement.lang = language;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The current language; components using it re-render when it changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage);
}

/** Locale used to format dates and numbers in the UI. */
export function locale(): string {
  return current;
}

export function t(key: MessageKey): string {
  return DICTIONARIES[current][key];
}

/** Translates `key` and replaces `{name}` placeholders with `values[name]`. */
export function format(key: MessageKey, values: Record<string, string>): string {
  return t(key).replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}
