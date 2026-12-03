// Icons for the code block's own controls, as markup: the block is drawn
// outside React. The same drawings as in sidebar/icons.tsx.

const icon = (paths: string, strokeWidth = 1.6) =>
  `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" ` +
  `stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `${paths}</svg>`;

export const COPY_ICON = icon(
  '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/>' +
    '<path d="M10.5 5.5V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7"/>',
);

export const CHECK_ICON = icon('<path d="M3.5 8.3l3 3 6-6.6"/>', 2);

/** Pointing down: a list opens below. */
export const CHEVRON_DOWN_ICON = icon('<path d="M4 6l4 4 4-4"/>');
