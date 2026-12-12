/** Words a minute an adult reads silently, a common estimate for both languages. */
const WORDS_PER_MINUTE = 200;

/** Counts runs of text with a letter or digit, so "—" or "•" are no words. */
export function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) count++;
  }
  return count;
}

/** Minutes to read `words`, at least one for any text. */
export function readingMinutes(words: number): number {
  return words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}
