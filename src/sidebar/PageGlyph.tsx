import { PageIcon } from "./icons";

/** The page emoji, or a neutral document icon when the page has none. */
export function PageGlyph({ icon }: { icon: string | null }) {
  return (
    <span className="page-glyph" aria-hidden="true">
      {icon ?? <PageIcon />}
    </span>
  );
}
