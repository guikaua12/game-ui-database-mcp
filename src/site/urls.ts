/**
 * Public gameuidatabase.com URLs. Listing links always use `/?…` (never `/index.php?…`,
 * which Cloudflare always challenges) with `set` first.
 */
export const SITE_ORIGIN = "https://www.gameuidatabase.com";

/** The site's homepage (also where the filter menus are). */
export const SITE_HOME = `${SITE_ORIGIN}/`;

/** Absolute URL for a site-relative link as it appears in site markup. */
export function absoluteUrl(href: string): string {
  return new URL(href, `${SITE_ORIGIN}/`).toString();
}

/**
 * Absolute site URL with repeated slashes in the path collapsed. The site writes some upload
 * links as `.com//uploads/…` (HUD crops, video posters); the single-slash form serves the same file.
 */
export function siteUrl(href: string): string {
  const url = new URL(href, `${SITE_ORIGIN}/`);
  url.pathname = url.pathname.replace(/\/{2,}/g, "/");
  return url.toString();
}

export function gameUrl(gameId: number): string {
  return `${SITE_ORIGIN}/gameData.php?id=${gameId}`;
}

export function screenPermalink(gameId: number, imageId: number): string {
  return `${SITE_ORIGIN}/gameData.php?id=${gameId}&autoload=${imageId}`;
}

/** A human-facing listing link, e.g. listingLink(1, "scrn=71"). */
export function listingLink(set: 0 | 1, query: string): string {
  return `${SITE_ORIGIN}/?set=${set}${query ? `&${query}` : ""}`;
}
