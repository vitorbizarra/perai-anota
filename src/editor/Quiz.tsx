import { useEffect, useMemo, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";

import { format, t } from "../i18n";
import { CheckIcon, CloseIcon, EyeIcon, EyeOffIcon, PencilIcon, PlusIcon, QuizIcon, RefreshIcon, TrashIcon } from "../sidebar/icons";
import { QuizContent, RichText } from "./QuizContent";
import { QuizContentEditor } from "./QuizContentEditor";
import { parseQuizContent } from "./quizMarkup";
import { quizOptions, quizToMarkdown, storeQuizOptions } from "./quizFormat";

/**
 * A multiple-choice question with one right alternative. Clicking an
 * alternative answers it: the right one turns green; a wrong one turns red,
 * shows the right one and, below, the explanation, which a button shows after
 * a right answer too. The answer is not saved, so the quiz can be taken again. In Markdown it is a ```quiz block (see
 * `quizFormat.ts`), which is how assistants write one through the MCP server.
 * The question and the explanation may hold formulas, code and tables (see
 * `quizMarkup.ts`).
 */

// A quiz just inserted from the slash menu opens its editor right away. The
// insert sets this; the next empty quiz drawn takes it.
let editNextEmpty = false;

/** Marks the quiz about to be inserted to open its editor once drawn. */
export function editNextQuiz(): void {
  editNextEmpty = true;
}

/** Letters for the alternatives: A, B, C... */
function letter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

interface QuizEditorProps {
  blockId: string;
  question: string;
  options: string[];
  correct: number;
  explanation: string;
  onChange: (props: { question?: string; options?: string; correct?: number; explanation?: string }) => void;
  onDone: () => void;
}

/** The fields of a quiz, in place of the quiz while it is edited. */
function QuizEditor({ blockId, question, options, correct, explanation, onChange, onDone }: QuizEditorProps) {
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);
  // The alternative to focus once drawn (a new one, or the one before a removed one).
  const [focusIndex, setFocusIndex] = useState<number | null>(null);

  useEffect(() => {
    if (focusIndex === null) return;
    optionRefs.current[focusIndex]?.focus();
    setFocusIndex(null);
  }, [focusIndex, options.length]);

  const setOptions = (next: string[], nextCorrect = correct) =>
    onChange({ options: storeQuizOptions(next), correct: nextCorrect });

  const addOption = (at: number) => {
    const next = [...options];
    next.splice(at, 0, "");
    setOptions(next, correct >= at ? correct + 1 : correct);
    setFocusIndex(at);
  };

  const removeOption = (index: number) => {
    const next = options.filter((_, i) => i !== index);
    const nextCorrect = index === correct ? -1 : index < correct ? correct - 1 : correct;
    setOptions(next, nextCorrect);
    setFocusIndex(Math.max(0, index - 1));
  };

  return (
    <div
      className="quiz-editor"
      onKeyDown={(event) => {
        if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
          event.preventDefault();
          onDone();
        }
      }}
    >
      <div className="quiz-field">
        <span className="quiz-field-label">{t("quizQuestion")}</span>
        <QuizContentEditor
          rows={2}
          value={question}
          label={t("quizQuestion")}
          placeholder={t("quizQuestionPlaceholder")}
          autoFocus={question === ""}
          onChange={(markdown) => onChange({ question: markdown })}
        />
      </div>

      <div className="quiz-field">
        <span className="quiz-field-label">{t("quizOptions")}</span>
        <div className="quiz-edit-options">
          {options.map((option, index) => (
            <div key={index} className="quiz-edit-option">
              <input
                type="radio"
                name={`quiz-${blockId}`}
                checked={index === correct}
                title={t("quizMarkRight")}
                aria-label={t("quizMarkRight")}
                onChange={() => onChange({ correct: index })}
              />
              <span className="quiz-option-letter">{letter(index)}</span>
              <input
                ref={(input) => {
                  optionRefs.current[index] = input;
                }}
                className="quiz-input"
                value={option}
                placeholder={format("quizOptionPlaceholder", { letter: letter(index) })}
                onChange={(event) => {
                  const next = [...options];
                  next[index] = event.target.value.replace(/\n/g, " ");
                  setOptions(next);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
                    event.preventDefault();
                    addOption(index + 1);
                  } else if (event.key === "Backspace" && option === "" && options.length > 1) {
                    event.preventDefault();
                    removeOption(index);
                  }
                }}
              />
              <button
                type="button"
                className="icon-button"
                title={t("quizRemoveOption")}
                aria-label={t("quizRemoveOption")}
                onClick={() => removeOption(index)}
              >
                <TrashIcon />
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="button small quiz-add-option" onClick={() => addOption(options.length)}>
          <PlusIcon />
          {t("quizAddOption")}
        </button>
        {options.length > 0 && correct < 0 && <span className="quiz-field-hint">{t("quizNoRightOption")}</span>}
      </div>

      <div className="quiz-field">
        <span className="quiz-field-label">{t("quizExplanation")}</span>
        <QuizContentEditor
          rows={3}
          value={explanation}
          label={t("quizExplanation")}
          placeholder={t("quizExplanationPlaceholder")}
          onChange={(markdown) => onChange({ explanation: markdown })}
        />
      </div>

      <div className="quiz-editor-footer">
        <span className="quiz-field-hint">{t("quizEditHint")}</span>
        <button type="button" className="button small" onClick={onDone}>
          <CheckIcon />
          {t("quizDone")}
        </button>
      </div>
    </div>
  );
}

export const quizBlockSpec = createReactBlockSpec(
  {
    type: "quiz",
    propSchema: {
      question: { default: "" },
      options: { default: "[]" },
      correct: { default: -1 },
      explanation: { default: "" },
    },
    content: "none",
  },
  {
    render: function QuizBlock({ block, editor }) {
      const { question, correct, explanation } = block.props;
      const options = useMemo(() => quizOptions(block.props.options), [block.props.options]);
      const editable = editor.isEditable;
      const [editing, setEditing] = useState(() => {
        if (!editable || !editNextEmpty || question !== "") return false;
        editNextEmpty = false;
        return true;
      });
      const [chosen, setChosen] = useState<number | null>(null);
      const [explained, setExplained] = useState(false);

      // A wrong answer shows the explanation; a right one offers it.
      const answer = (index: number) => {
        setChosen(index);
        setExplained(index !== correct);
      };

      // A change to the alternatives starts the quiz over.
      useEffect(() => setChosen(null), [block.props.options, correct]);

      const update = (props: Partial<typeof block.props>) => editor.updateBlock(block.id, { props });
      const done = () => {
        setEditing(false);
        // Back to the text, after the quiz.
        const next = editor.getNextBlock(block.id);
        if (next) editor.setTextCursorPosition(next, "start");
        editor.focus();
      };

      const answered = chosen !== null;
      const right = answered && chosen === correct;
      const hasExplanation = explanation.trim() !== "";
      const empty = question.trim() === "" && options.length === 0;

      return (
        <div className={editing ? "quiz is-editing" : "quiz"} contentEditable={false}>
          <div className="quiz-header">
            <span className="quiz-icon">
              <QuizIcon />
            </span>
            <span className="quiz-label">{t("quizLabel")}</span>
            {editable && !editing && (
              <button
                type="button"
                className="icon-button quiz-edit"
                title={t("quizEdit")}
                aria-label={t("quizEdit")}
                onClick={() => setEditing(true)}
              >
                <PencilIcon />
              </button>
            )}
          </div>

          {editing ? (
            <QuizEditor
              blockId={block.id}
              question={question}
              options={options}
              correct={correct}
              explanation={explanation}
              onChange={update}
              onDone={done}
            />
          ) : empty ? (
            <div className="quiz-empty">{editable ? t("quizEmptyEditable") : t("quizEmpty")}</div>
          ) : (
            <>
              {question.trim() !== "" && (
                <QuizContent className="quiz-question" markdown={question} />
              )}
              <div className="quiz-options">
                {options.map((option, index) => {
                  const state = !answered
                    ? ""
                    : index === correct
                      ? " is-right"
                      : index === chosen
                        ? " is-wrong"
                        : " is-faded";
                  return (
                    <button
                      key={index}
                      type="button"
                      className={`quiz-option${state}`}
                      disabled={answered}
                      onClick={() => answer(index)}
                    >
                      <span className="quiz-option-letter">{letter(index)}</span>
                      <span className="quiz-option-text">
                        <RichText text={option} />
                      </span>
                      {answered && index === correct && <CheckIcon />}
                      {answered && index === chosen && index !== correct && <CloseIcon />}
                    </button>
                  );
                })}
              </div>

              {answered && (
                <div className={right ? "quiz-result is-right" : "quiz-result is-wrong"}>
                  <div className="quiz-result-header">
                    <span className="quiz-result-title">
                      {right
                        ? t("quizRight")
                        : correct >= 0
                          ? format("quizWrong", { letter: letter(correct) })
                          : t("quizWrongNoAnswer")}
                    </span>
                    {hasExplanation && (
                      <button
                        type="button"
                        className="button small"
                        aria-expanded={explained}
                        onClick={() => setExplained(!explained)}
                      >
                        {explained ? <EyeOffIcon /> : <EyeIcon />}
                        {explained ? t("quizHideExplanation") : t("quizShowExplanation")}
                      </button>
                    )}
                    <button type="button" className="button small" onClick={() => setChosen(null)}>
                      <RefreshIcon />
                      {t("quizRetry")}
                    </button>
                  </div>
                  {hasExplanation && explained && (
                    <QuizContent className="quiz-explanation" markdown={explanation} />
                  )}
                </div>
              )}
            </>
          )}
        </div>
      );
    },
    toExternalHTML: ({ block }) => {
      const options = quizOptions(block.props.options);
      return (
        <div className="quiz" data-quiz={quizToMarkdown(block.props)}>
          {parseQuizContent(block.props.question).map((part, index) => {
            if (part.type === "code") {
              return (
                <pre key={index}>
                  <code>{part.code}</code>
                </pre>
              );
            }
            if (part.type === "table") {
              return (
                <table key={index}>
                  <tbody>
                    {part.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (r === 0 ? <th key={c}>{cell}</th> : <td key={c}>{cell}</td>))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            }
            return (
              <p key={index}>{part.type === "math" ? `$$${part.latex}$$` : <strong>{part.text}</strong>}</p>
            );
          })}
          <ol type="A">
            {options.map((option, index) => (
              <li key={index}>{option}</li>
            ))}
          </ol>
        </div>
      );
    },
  },
);
