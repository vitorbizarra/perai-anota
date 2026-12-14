import { BlockNoteSchema, createCodeBlockSpec } from "@blocknote/core";
import { codeBlockOptions, syntaxHighlighter } from "@blocknote/code-block";
import { withMultiColumn } from "@blocknote/xl-multi-column";

import { createCodeCopyButton } from "./codeBlockCopy";
import { createLanguagePicker, type Language } from "./codeBlockLanguage";
import { pageLinkSpec } from "./pageLinks";
import { linkCardSpec } from "./LinkCard";
import { inlineMathSpec, mathBlockSpec } from "./math";

const baseCodeBlock = createCodeBlockSpec({ ...codeBlockOptions, defaultLanguage: "text" });
const baseRender = baseCodeBlock.implementation.render!;

const languages: Language[] = Object.entries(codeBlockOptions.supportedLanguages).map(
  ([id, language]) => ({ id, ...language }),
);

/**
 * BlockNote's code block with the app's own language picker and a copy
 * button. Its `render` draws a native <select> in a non-editable box before
 * the code; both controls go in that box, and the <select> is hidden (see
 * App.css). Only in the editor: not in the HTML made for copying or exporting
 * blocks.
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

      const picker = createLanguagePicker({
        languages,
        current: block.props.language,
        editable: editor.isEditable,
        // Redraws the block, with this picker showing the new language.
        onPick: (language) => editor.updateBlock(block.id, { props: { language } }),
        onDone: () => editor.focus(),
      });
      const copy = createCodeCopyButton(() => {
        const content = editor.getBlock(block.id)?.content;
        return Array.isArray(content) ? content.map((part) => part.text).join("") : "";
      });
      box.append(picker.dom, copy.dom);
      // `stopEvent` is a ProseMirror node view hook that BlockNote's types leave
      // out but passes through.
      const view: typeof rendered & { stopEvent: (event: Event) => boolean } = {
        ...rendered,
        // The controls redraw themselves (an open menu, "Copied"). ProseMirror
        // would take any change outside the code as the block's own and redraw
        // the whole block, which hid the controls while hovered.
        ignoreMutation: (mutation) =>
          box.contains(mutation.target) || (rendered.ignoreMutation?.(mutation) ?? false),
        // The controls handle their own events. ProseMirror would otherwise take
        // a click on them as a click in the text: it focuses the editor and
        // cancels the mousedown.
        stopEvent: (event) => event.target instanceof Node && box.contains(event.target),
        destroy: () => {
          picker.destroy();
          copy.destroy();
          rendered.destroy?.();
        },
      };
      return view;
    },
  },
};

/**
 * The editor schema: BlockNote's defaults, plus columns, links to other pages,
 * link cards, formulas (a block and inline) and a code block that offers a
 * language picker and a copy button. New code blocks start as plain text, as
 * they did before.
 */
export const editorSchema = withMultiColumn(BlockNoteSchema.create()).extend({
  blockSpecs: {
    codeBlock,
    linkCard: linkCardSpec(),
    math: mathBlockSpec(),
  },
  inlineContentSpecs: {
    pageLink: pageLinkSpec,
    inlineMath: inlineMathSpec,
  },
});

/** Colors code blocks by their language, with Shiki loaded on first use. */
export { syntaxHighlighter };
