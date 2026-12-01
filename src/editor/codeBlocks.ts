import { BlockNoteSchema, createCodeBlockSpec } from "@blocknote/core";
import { codeBlockOptions, syntaxHighlighter } from "@blocknote/code-block";

/**
 * The editor schema: BlockNote's default blocks, with a code block that offers
 * a language picker. New code blocks start as plain text, as they did before.
 */
export const editorSchema = BlockNoteSchema.create().extend({
  blockSpecs: {
    codeBlock: createCodeBlockSpec({ ...codeBlockOptions, defaultLanguage: "text" }),
  },
});

/** Colors code blocks by their language, with Shiki loaded on first use. */
export { syntaxHighlighter };
