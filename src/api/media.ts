import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { IS_MOBILE } from "../platform";

/** Mirrors `media::URL_PREFIX` in Rust: how pages refer to stored files. */
const URL_PREFIX = "perai-media://";
/** Mirrors `media::SCHEME` in Rust. */
const SCHEME = "perai-media";

/**
 * Stores a file added to a page in the app's media folder (never online) and
 * returns the `perai-media://` URL to keep in the page.
 */
export async function saveMedia(file: File): Promise<string> {
  // Android's IPC drops a raw body, so there the bytes travel as base64.
  if (IS_MOBILE) {
    return invoke<string>("save_media", { name: encodeURIComponent(file.name), data: await toBase64(file) });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return invoke<string>("save_media", bytes, {
    headers: { "x-file-name": encodeURIComponent(file.name) },
  });
}

/** A file's bytes in base64, without the `data:` prefix a FileReader adds. */
function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Deletes the given stored files that no page (including those in the trash)
 * uses any more.
 */
export function cleanUpUnusedMedia(urls: Iterable<string>): Promise<void> {
  return invoke("clean_up_unused_media", { urls: [...urls] });
}

/** Every `perai-media://` URL mentioned in a page's content (as JSON text). */
export function mediaUrlsIn(text: string): string[] {
  return text.match(/perai-media:\/\/[A-Za-z0-9.-]+/g) ?? [];
}

/**
 * The URL the webview loads a stored file from. The scheme's URL differs per
 * platform (`http://perai-media.localhost/` on Windows), so pages keep the
 * stable `perai-media://` form and it is resolved only for display.
 */
export function resolveMediaUrl(url: string): string {
  if (!url.startsWith(URL_PREFIX)) return url;
  return convertFileSrc(url.slice(URL_PREFIX.length), SCHEME);
}

/** Mirrors `link_preview::LinkPreview` in Rust; `image` is a stored file or "". */
export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

/** Goes online to read a web page's title, description and picture. */
export function fetchLinkPreview(url: string): Promise<LinkPreview> {
  return invoke("fetch_link_preview", { url });
}

/** Opens a web address in the system's browser. */
export function openUrl(url: string): Promise<void> {
  return invoke("open_url", { url });
}
