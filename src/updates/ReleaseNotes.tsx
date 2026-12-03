import type { ReactNode } from "react";

import type { Language } from "../i18n";

// The release notes come from the GitHub release (see
// .github/release-notes/): English first, a `---` line, then Portuguese under
// "## Novidades". They use a small part of Markdown, drawn here as text
// (never as HTML): `**Group**` lines, `- ` items, paragraphs, `**bold**`,
// `code` and `<kbd>keys</kbd>` in a line, and GitHub alerts (`> [!IMPORTANT]`).
//
// The installed version draws the notes of the next one, so the notes can
// only use what the oldest renderer still in use knows: 0.1.4 and older show
// `<kbd>` as plain text. Keep HTML out of the notes; write keys as **Ctrl**.

/** The part of the notes in the UI language, without its "What's new" heading. */
export function notesForLanguage(notes: string, language: Language): string {
  const text = notes.replace(/\r\n/g, "\n");
  const parts = text.split(/\n-{3,}\n/);
  const pick =
    parts.length > 1
      ? (language === "pt-BR"
          ? parts.find((part) => /^\s*##\s*Novidades/m.test(part))
          : parts.find((part) => !/^\s*##\s*Novidades/m.test(part))) ?? parts[0]
      : text;
  return pick.replace(/^\s*##[^\n]*\n/, "").trim();
}

/** `**bold**`, `code` and `<kbd>` keys inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|<kbd>[^<]+<\/kbd>)/).map((piece, index) => {
    if (piece.startsWith("<kbd>") && piece.endsWith("</kbd>")) {
      return <kbd key={index}>{piece.slice(5, -6)}</kbd>;
    }
    if (piece.startsWith("**") && piece.endsWith("**") && piece.length > 4) {
      return <strong key={index}>{piece.slice(2, -2)}</strong>;
    }
    if (piece.startsWith("`") && piece.endsWith("`") && piece.length > 2) {
      return <code key={index}>{piece.slice(1, -1)}</code>;
    }
    return piece;
  });
}

type Block =
  | { kind: "group"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; text: string }
  | { kind: "alert"; text: string };

function parse(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;
    if (line.startsWith(">")) {
      const quoted: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        const content = lines[i].trim().replace(/^>\s?/, "");
        if (!/^\[!\w+\]$/.test(content)) quoted.push(content);
        i++;
      }
      i--;
      blocks.push({ kind: "alert", text: quoted.join(" ").trim() });
    } else if (/^[-*]\s+/.test(line)) {
      const item = line.replace(/^[-*]\s+/, "");
      const last = blocks[blocks.length - 1];
      if (last?.kind === "list") last.items.push(item);
      else blocks.push({ kind: "list", items: [item] });
    } else if (/^#{1,6}\s+/.test(line)) {
      blocks.push({ kind: "group", text: line.replace(/^#{1,6}\s+/, "") });
    } else if (/^\*\*[^*]+\*\*$/.test(line)) {
      blocks.push({ kind: "group", text: line.slice(2, -2) });
    } else {
      const last = blocks[blocks.length - 1];
      if (last?.kind === "paragraph" && lines[i - 1]?.trim() !== "") last.text += ` ${line}`;
      else blocks.push({ kind: "paragraph", text: line });
    }
  }
  return blocks;
}

export function ReleaseNotes({ markdown }: { markdown: string }) {
  return (
    <div className="release-notes">
      {parse(markdown).map((block, index) => {
        switch (block.kind) {
          case "group":
            return <h4 key={index}>{inline(block.text)}</h4>;
          case "list":
            return (
              <ul key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{inline(item)}</li>
                ))}
              </ul>
            );
          case "alert":
            return (
              <p key={index} className="release-notes-alert">
                {inline(block.text)}
              </p>
            );
          default:
            return <p key={index}>{inline(block.text)}</p>;
        }
      })}
    </div>
  );
}
