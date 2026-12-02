import { useSyncExternalStore } from "react";

import { en } from "./en";
import { ptBR, type MessageKey } from "./pt-BR";

export type { MessageKey };

/** Supported UI languages; each id is also its BCP 47 locale tag. */
export type Language = "pt-BR" | "en";
export const LANGUAGES: readonly Language[] = ["pt-BR", "en"];

/** A language, or "system" to follow the operating system's. */
export type LanguagePreference = Language | "system";

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { "pt-BR": ptBR, en };
const STORAGE_KEY = "perai-anota.language";

/** The supported language closest to the operating system's. */
export function systemLanguage(): Language {
  return navigator.language.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

/** The saved choice; with none saved yet the app follows the system. */
function initialPreference(): LanguagePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "pt-BR" || stored === "en" || stored === "system") return stored;
  return "system";
}

function resolve(preference: LanguagePreference): Language {
  return preference === "system" ? systemLanguage() : preference;
}

let preference: LanguagePreference = initialPreference();
let current: Language = resolve(preference);
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return current;
}

export function getLanguagePreference(): LanguagePreference {
  return preference;
}

/** Changes the UI language, remembers it and re-renders subscribed components. */
export function setLanguage(next: LanguagePreference): void {
  if (next === preference) return;
  preference = next;
  current = resolve(next);
  localStorage.setItem(STORAGE_KEY, next);
  document.documentElement.lang = current;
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

/** The saved choice, which may be "system"; re-renders when it changes. */
export function useLanguagePreference(): LanguagePreference {
  return useSyncExternalStore(subscribe, getLanguagePreference);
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
