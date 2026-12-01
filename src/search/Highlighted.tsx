import { MATCH_END, MATCH_START } from "../api/pages";

/**
 * Renders an FTS5 snippet, turning the private-use match markers into <mark>
 * elements. Text is rendered as React text nodes, never as HTML.
 */
export function Highlighted({ text }: { text: string }) {
  const parts = text.split(MATCH_START);
  return (
    <>
      {parts[0]}
      {parts.slice(1).map((part, index) => {
        const end = part.indexOf(MATCH_END);
        if (end === -1) return <mark key={index}>{part}</mark>;
        return (
          <span key={index}>
            <mark>{part.slice(0, end)}</mark>
            {part.slice(end + MATCH_END.length)}
          </span>
        );
      })}
    </>
  );
}
