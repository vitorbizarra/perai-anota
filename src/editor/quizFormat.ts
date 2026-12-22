import { quizContentToText } from "./quizMarkup";

/**
 * The data of a quiz block (`Quiz.tsx`) and its Markdown form, a fenced block
 * that assistants write through the MCP server:
 *
 * ```quiz
 * What is the capital of France?
 * - [ ] Lyon
 * - [x] Paris
 * > Paris has been the capital since 987.
 * ```
 *
 * The lines before the first alternative are the question; `- [x]` marks the
 * right alternative; `>` lines are the explanation. Both may hold tables, code
 * fences and `$$` formulas (see `quizMarkup.ts`); the block then takes a longer
 * fence than theirs.
 * Mirrors the quiz section of `src-tauri/src/markdown.rs`.
 */

export interface QuizProps {
  question: string;
  /** The alternatives as a JSON array: BlockNote props hold only plain values. */
  options: string;
  /** Index of the right alternative; -1 while none is marked. */
  correct: number;
  explanation: string;
}

/** The alternatives of a quiz, from its `options` prop. */
export function quizOptions(options: unknown): string[] {
  if (typeof options !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(options);
    return Array.isArray(parsed) ? parsed.map((option) => String(option)) : [];
  } catch {
    return [];
  }
}

/** The `options` prop for a list of alternatives. */
export function storeQuizOptions(options: readonly string[]): string {
  return JSON.stringify(options);
}

/** A quiz as a ```quiz block. */
export function quizToMarkdown(props: Partial<QuizProps>): string {
  const question = (props.question ?? "").trim();
  const lines = question ? question.split("\n").map((line) => line.trimEnd()) : [];
  quizOptions(props.options).forEach((option, index) => {
    const mark = index === props.correct ? "x" : " ";
    lines.push(`- [${mark}] ${option.replace(/\n/g, " ")}`);
  });
  const explanation = (props.explanation ?? "").trim();
  if (explanation) {
    for (const line of explanation.split("\n")) {
      const text = line.trimEnd();
      lines.push(text ? `> ${text}` : ">");
    }
  }
  const body = lines.join("\n");
  // More backticks than the quiz holds, so a fence inside it does not close it.
  const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}quiz\n${body}\n${fence}`;
}

/** The text of a quiz for the search index: question, alternatives, explanation. */
export function quizToText(props: Partial<QuizProps>): string {
  return [
    quizContentToText(props.question ?? ""),
    ...quizOptions(props.options),
    quizContentToText(props.explanation ?? ""),
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}
