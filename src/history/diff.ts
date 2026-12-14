/**
 * Line and word differences between two versions of a page, as Markdown text.
 * A longest-common-subsequence diff, after setting aside the lines both ends
 * share, which is usually most of a page.
 */

/** A piece of text that is in both versions, only in the newer one or only in the older one. */
export interface Part {
  kind: "same" | "added" | "removed";
  text: string;
}

/** One line of the comparison. A changed line comes as a removed and an added line, with its words marked. */
export interface DiffLine {
  kind: "same" | "added" | "removed";
  /** The line's words, those that changed marked as added or removed. */
  parts: Part[];
}

/** Above this many cells, the middle of the texts is compared as one block, to stay quick. */
const MAX_CELLS = 4_000_000;

type Kind = Part["kind"];

/** Longest common subsequence of `a` and `b`: each item of both, in order, and where it is. */
function diffSequences(a: readonly string[], b: readonly string[]): Part[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const parts: Part[] = [];
  const push = (kind: Kind, items: readonly string[]) => {
    for (const text of items) parts.push({ kind, text });
  };
  push("same", a.slice(0, start));

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n > 0 && m > 0 && (n + 1) * (m + 1) <= MAX_CELLS) {
    // lengths[i * (m + 1) + j]: LCS of midA[i..] and midB[j..].
    const width = m + 1;
    const lengths = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lengths[i * width + j] =
          midA[i] === midB[j]
            ? lengths[(i + 1) * width + j + 1] + 1
            : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        push("same", [midA[i]]);
        i++;
        j++;
      } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
        push("removed", [midA[i]]);
        i++;
      } else {
        push("added", [midB[j]]);
        j++;
      }
    }
    push("removed", midA.slice(i));
    push("added", midB.slice(j));
  } else {
    push("removed", midA);
    push("added", midB);
  }
  push("same", a.slice(endA));
  return parts;
}

/** Words of two lines compared, with neighbouring words of the same kind joined. */
function diffWords(older: string, newer: string): Part[] {
  const merged: Part[] = [];
  for (const part of diffSequences(tokens(older), tokens(newer))) {
    const last = merged[merged.length - 1];
    if (last?.kind === part.kind) last.text += part.text;
    else merged.push({ ...part });
  }
  return merged;
}

/** Words, runs of spaces and single punctuation marks, so changes stay small. */
function tokens(line: string): string[] {
  return line.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
}

/** How much of two lines is the same, from 0 to 1: enough to show them as one changed line. */
function similarity(parts: Part[]): number {
  let same = 0;
  let total = 0;
  for (const part of parts) {
    const length = part.text.trim().length;
    total += length;
    if (part.kind === "same") same += length;
  }
  return total === 0 ? 1 : same / total;
}

/**
 * Compares the older text with the newer one, line by line. Lines removed and
 * added in the same place that are alike are paired, and their changed words marked.
 */
export function diffLines(older: string, newer: string): DiffLine[] {
  const parts = diffSequences(older.split("\n"), newer.split("\n"));
  const lines: DiffLine[] = [];
  let index = 0;
  while (index < parts.length) {
    const part = parts[index];
    if (part.kind === "same") {
      lines.push({ kind: "same", parts: [part] });
      index++;
      continue;
    }
    // A block of changes: the removed lines, then the added ones.
    const removed: string[] = [];
    const added: string[] = [];
    while (index < parts.length && parts[index].kind !== "same") {
      (parts[index].kind === "removed" ? removed : added).push(parts[index].text);
      index++;
    }
    const removedLines: DiffLine[] = [];
    const addedLines: DiffLine[] = [];
    removed.forEach((line, i) => {
      const counterpart = added[i];
      const words = counterpart === undefined ? null : diffWords(line, counterpart);
      if (words && similarity(words) >= 0.3) {
        removedLines.push({ kind: "removed", parts: words.filter((p) => p.kind !== "added") });
        addedLines.push({ kind: "added", parts: words.filter((p) => p.kind !== "removed") });
      } else {
        removedLines.push({ kind: "removed", parts: [{ kind: "removed", text: line }] });
        if (counterpart !== undefined) {
          addedLines.push({ kind: "added", parts: [{ kind: "added", text: counterpart }] });
        }
      }
    });
    for (const line of added.slice(removed.length)) {
      addedLines.push({ kind: "added", parts: [{ kind: "added", text: line }] });
    }
    lines.push(...removedLines, ...addedLines);
  }
  return lines;
}

/** How many lines were added and removed. */
export function countChanges(lines: readonly DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "added") added++;
    else if (line.kind === "removed") removed++;
  }
  return { added, removed };
}
