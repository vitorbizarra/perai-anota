import { resolveMediaUrl } from "../api/media";

/** True when an icon is an uploaded image (a stored file) rather than an emoji. */
export function isImageIcon(icon: string | null | undefined): icon is string {
  return icon?.startsWith("perai-media://") ?? false;
}

/**
 * A page or workspace icon: the emoji as text, or the uploaded image scaled
 * to the surrounding font size.
 */
export function IconContent({ icon }: { icon: string }) {
  if (!isImageIcon(icon)) return <>{icon}</>;
  return <img className="icon-image" src={resolveMediaUrl(icon)} alt="" draggable={false} />;
}
