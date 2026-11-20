/**
 * The site's uploaded files (`https://www.gameuidatabase.com/uploads/…`): screenshots,
 * thumbnails, HUD-element crops, logos, video posters and MP4s. What counts as one, its one
 * spelling, how big it is, and fetching it as an image.
 */
import { ParseError } from "../errors.js";
import type { SiteFetcher } from "./fetcher.js";
import { SITE_ORIGIN, siteUrl } from "./urls.js";

const UPLOADS_HOST = new URL(SITE_ORIGIN).host;

/**
 * The upload's canonical URL, or `undefined` when `input` is not an https
 * www.gameuidatabase.com `/uploads/` URL. One spelling per file: the site writes some
 * upload links with a double slash (`//uploads/uxthumbs/…`), and a query string or
 * fragment does not change a static file.
 */
export function uploadUrl(input: string): string | undefined {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.host !== UPLOADS_HOST || url.username || url.password) return undefined;
  const canonical = new URL(siteUrl(url.toString()));
  canonical.search = "";
  canonical.hash = "";
  return canonical.pathname.startsWith("/uploads/") ? canonical.toString() : undefined;
}

/** Thumbnails (`_thumb.jpg`, video posters too), HUD-element crops and logos: small files. */
export function isThumbnailSized(url: string): boolean {
  const path = new URL(url).pathname;
  return /_thumb\.[a-z]+$/i.test(path) || /^\/uploads\/(uxthumbs|logo)\//.test(path);
}

export function isVideoFile(url: string): boolean {
  return /\.mp4$/i.test(new URL(url).pathname);
}

/** An upload as an image (base64 + MIME type). A non-image answer is a `ParseError`, never passed off as an image. */
export async function fetchUploadImage(fetcher: SiteFetcher, url: string): Promise<{ data: string; mimeType: string }> {
  const res = await fetcher.getBinary(url);
  const mimeType = res.headers["content-type"]?.split(";")[0]!.trim().toLowerCase() ?? "";
  if (!mimeType.startsWith("image/")) {
    throw new ParseError(url, `the site answered with ${mimeType || "no content type"}, not an image`);
  }
  return { data: res.body.toString("base64"), mimeType };
}
