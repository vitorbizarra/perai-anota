/** A secret field's props; `value` is encrypted (`perai1:…`), or empty. */
export interface SecretProps {
  label: string;
  value: string;
}

/**
 * A secret field as a ```secret block: its label, then its encrypted value.
 * Mirrors `secret_to_markdown` in `markdown.rs`.
 */
export function secretToMarkdown({ label = "", value = "" }: Partial<SecretProps>): string {
  const lines = [label.replace(/\s*\n\s*/g, " ").trim(), value].filter(Boolean);
  const longest = Math.max(2, ...(lines.join("\n").match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return [`${fence}secret`, ...lines, fence].join("\n");
}
