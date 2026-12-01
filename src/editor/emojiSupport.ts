// Detects the newest Unicode emoji version the system font can draw, so the
// picker can hide emojis that would show as empty boxes or as broken-up
// sequences (e.g. Windows 10 stopped at roughly emoji 12).

/** One emoji per version, newest first. ZWJ sequences catch partial support. */
const VERSION_SAMPLES: [version: number, emoji: string][] = [
  [16, "🫩"],
  [15.1, "🙂‍↔️"],
  [15, "🫨"],
  [14, "🫠"],
  [13.1, "😶‍🌫️"],
  [13, "🥲"],
  [12.1, "🧑‍🦰"],
  [12, "🥱"],
  [11, "🥰"],
  [5, "🤩"],
];

/** Emoji that every color emoji font has; its width is the single-glyph reference. */
const REFERENCE_EMOJI = "😀";
const CANVAS_SIZE = 32;

let cachedVersion: number | null = null;

function createContext(): CanvasRenderingContext2D | null {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_SIZE;
  canvas.height = CANVAS_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  // Use the app's font stack so the test matches how the picker renders emoji.
  ctx.font = `${CANVAS_SIZE * 0.75}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.textBaseline = "top";
  return ctx;
}

/** True when some drawn pixel is clearly colored (missing glyphs are monochrome). */
function hasColor(ctx: CanvasRenderingContext2D, emoji: string): boolean {
  ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  ctx.fillStyle = "#000";
  ctx.fillText(emoji, 0, 0);
  const pixels = ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE).data;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
    if (a > 0 && Math.max(r, g, b) - Math.min(r, g, b) > 40) return true;
  }
  return false;
}

function rendersAsOneColorGlyph(
  ctx: CanvasRenderingContext2D,
  emoji: string,
  referenceWidth: number,
): boolean {
  // An unsupported ZWJ sequence draws its parts side by side, so it is wider.
  return ctx.measureText(emoji).width < referenceWidth * 1.5 && hasColor(ctx, emoji);
}

/**
 * The newest emoji version that renders correctly here. Returns Infinity when
 * detection is not possible, so nothing gets hidden by mistake.
 */
export function supportedEmojiVersion(): number {
  if (cachedVersion !== null) return cachedVersion;
  const ctx = createContext();
  if (!ctx || !hasColor(ctx, REFERENCE_EMOJI)) {
    cachedVersion = Infinity;
    return cachedVersion;
  }
  const referenceWidth = ctx.measureText(REFERENCE_EMOJI).width;
  const supported = VERSION_SAMPLES.find(([, emoji]) =>
    rendersAsOneColorGlyph(ctx, emoji, referenceWidth),
  );
  cachedVersion = supported ? supported[0] : 1;
  return cachedVersion;
}
