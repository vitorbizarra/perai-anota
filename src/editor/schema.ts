import { BlockNoteSchema, createCodeBlockSpec } from "@blocknote/core";
import { codeBlockOptions, syntaxHighlighter } from "@blocknote/code-block";
import { withMultiColumn } from "@blocknote/xl-multi-column";

import { createCodeCopyButton } from "./codeBlockCopy";
import { pageLinkSpec } from "./pageLinks";

const baseCodeBlock = createCodeBlockSpec({ ...codeBlockOptions, defaultLanguage: "text" });
const baseRender = baseCodeBlock.implementation.render!;

/**
 * BlockNote's code block with a copy button. Its `render` draws the language
 * picker in a non-editable box before the code; the button goes in that box,
 * which ProseMirror leaves alone. Only in the editor: not in the HTML made for
 * copying or exporting blocks.
 */
const codeBlock: typeof baseCodeBlock = {
  ...baseCodeBlock,
  implementation: {
    ...baseCodeBlock.implementation,
    render(block, editor) {
      const rendered = baseRender.call(this, block, editor);
      if (!this || !("renderType" in this) || this.renderType !== "nodeView") return rendered;

      const box = Array.from(rendered.dom.childNodes).find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.contentEditable === "false",
      );
      if (!box) return rendered;

      const copy = createCodeCopyButton(() => {
        const content = editor.getBlock(block.id)?.content;
        return Array.isArray(content) ? content.map((part) => part.text).join("") : "";
      });
      box.appendChild(copy.dom);
      // `stopEvent` is a ProseMirror node view hook that BlockNote's types leave
      // out but passes through.
      const view: typeof rendered & { stopEvent: (event: Event) => boolean } = {
        ...rendered,
        // The button redraws itself (icon, "Copied"). ProseMirror would take any
        // change outside the code as the block's own and redraw the whole block,
        // which also hid the button and language picker while hovered.
        ignoreMutation: (mutation) =>
          copy.dom.contains(mutation.target) || (rendered.ignoreMutation?.(mutation) ?? false),
        // The picker and the button handle their own events. ProseMirror would
        // otherwise take a click on them as a click in the text: it focuses the
        // editor and cancels the mousedown, so the picker's list never opened.
        stopEvent: (event) => event.target instanceof Node && box.contains(event.target),
        destroy: () => {
          copy.destroy();
          rendered.destroy?.();
        },
      };
      return view;
    },
  },
};

/**
 * The editor schema: BlockNote's defaults, plus columns, links to other pages
 * and a code block that offers a language picker and a copy button. New code
 * blocks start as plain text, as they did before.
 */
export const editorSchema = withMultiColumn(BlockNoteSchema.create()).extend({
  blockSpecs: {
    codeBlock,
  },
  inlineContentSpecs: {
    pageLink: pageLinkSpec,
  },
});

/** Colors code blocks by their language, with Shiki loaded on first use. */
export { syntaxHighlighter };
