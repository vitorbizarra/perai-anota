import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";

import { highlightCode } from "./codeHighlight";
import { renderLatex } from "./math";
import { parseQuizContent, type QuizPart } from "./quizMarkup";

/** Draws the text of a quiz: see `quizMarkup.ts` for what it may hold. */

const INLINE =
  /`([^`\n]+)`|\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|(?<![\w*])\*\*(?=\S)([^\n]+?)(?<=\S)\*\*(?![\w*])/g;

/** Text with `$...$` and `$$...$$` formulas, `` `code` `` and `**bold**`. */
export function RichText({ text }: { text: string }) {
  const nodes = useMemo(() => {
    const out: ReactNode[] = [];
    let last = 0;
    for (const match of text.matchAll(INLINE)) {
      const [whole, code, display, inline, bold] = match;
      if (match.index > last) out.push(text.slice(last, match.index));
      if (code !== undefined) out.push(<code className="quiz-inline-code">{code}</code>);
      else if (bold !== undefined) out.push(<strong><RichText text={bold} /></strong>);
      else {
        const html = renderLatex((display ?? inline).trim(), display !== undefined);
        out.push(<span className="quiz-math" dangerouslySetInnerHTML={{ __html: html }} />);
      }
      last = match.index + whole.length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }, [text]);
  return nodes.map((node, index) => <Fragment key={index}>{node}</Fragment>);
}

/** Code with its colors, which arrive after the text: the language loads first. */
function Code({ code, language }: { code: string; language: string }) {
  const [colored, setColored] = useState<{ code: string; html: string } | null>(null);
  useEffect(() => {
    let current = true;
    highlightCode(code, language)
      .then((html) => {
        if (current) setColored(html === null ? null : { code, html });
      })
      .catch((e: unknown) => console.error("Highlighting failed", e));
    return () => {
      current = false;
    };
  }, [code, language]);
  return (
    <pre className="quiz-code">
      {colored?.code === code ? (
        <code dangerouslySetInnerHTML={{ __html: colored.html }} />
      ) : (
        <code>{code}</code>
      )}
    </pre>
  );
}

function Part({ part }: { part: QuizPart }) {
  if (part.type === "text") {
    return (
      <div className="quiz-text">
        <RichText text={part.text} />
      </div>
    );
  }
  if (part.type === "code") return <Code code={part.code} language={part.language} />;
  if (part.type === "math") {
    return (
      <div className="quiz-math" dangerouslySetInnerHTML={{ __html: renderLatex(part.latex, true) }} />
    );
  }
  const [header, ...body] = part.rows;
  const style = (column: number) => ({ textAlign: part.align[column] ?? undefined });
  return (
    <div className="quiz-table-scroll">
      <table className="quiz-table">
        <thead>
          <tr>
            {header.map((cell, column) => (
              <th key={column} style={style(column)}>
                <RichText text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column} style={style(column)}>
                  <RichText text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A question or an explanation, with its tables, code and formulas. */
export function QuizContent({ markdown, className }: { markdown: string; className: string }) {
  const parts = useMemo(() => parseQuizContent(markdown), [markdown]);
  return (
    <div className={`quiz-content ${className}`}>
      {parts.map((part, index) => (
        <Part key={index} part={part} />
      ))}
    </div>
  );
}
