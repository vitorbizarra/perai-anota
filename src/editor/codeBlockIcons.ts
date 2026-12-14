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

/** Angle brackets: the code of a diagram. */
export const CODE_ICON = icon('<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>');

/** Three linked boxes: a diagram. */
export const DIAGRAM_ICON = icon(
  '<rect x="2" y="2.5" width="4.5" height="3.5" rx="1"/>' +
    '<rect x="9.5" y="10" width="4.5" height="3.5" rx="1"/>' +
    '<rect x="2" y="10" width="4.5" height="3.5" rx="1"/>' +
    '<path d="M4.25 6v4M6.5 11.75h3"/>',
);
