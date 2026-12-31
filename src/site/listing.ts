/**
 * Listings: the site's browse pages, in the games view or the screens view.
 *
 * Page 1 always comes from `/?<canonical query>` (never `/index.php?`, which Cloudflare always
 * challenges). Later pages come from `queryScreens.php?<same query>&curr=<offset>`
 * (`fetchLaterPage`); the cursor that walks them is in tools/browse-pagination.ts.
 * Callers get domain items only: the markup is parsed here, by view.
 */
import { HTMLElement, parse } from "node-html-parser";
import { ParseError, SiteHttpError } from "../errors.js";
import type { SiteFetcher } from "./fetcher.js";
import { cleanText, numberParam } from "./markup.js";
import { SITE_ORIGIN, gameUrl, siteUrl } from "./urls.js";

/** Which listing: games that have matching screens, or the screens themselves. */
export type ListingView = "games" | "screens";

/** The site's `set` parameter for each view; used only when building URLs. */
const SET_PARAM: Record<ListingView, number> = { games: 0, screens: 1 };

/** Listing filters, already resolved to site IDs. */
export interface ListingFilters {
  scrn?: number;
  /** Omitted (and not sent) for 0, the default A-Z order. */
  sort?: number;
  /** Videos first (`vid=1`); reorders, does not filter. */
  vid?: boolean;
  plat?: number;
  series?: number;
  /** Tag IDs, combined with AND by the site. Sent sorted ascending, without duplicates. */
  tags?: number[];
  /** Colour filter: `<hueId>-<shadeId>-<accent>` or `<rrggbb>-1-<accent>` (#8, see tools/browse-colour.ts). */
  hex?: string;
  /** OCR text inside screenshots. */
  text?: string;
}

/** One listing query: a view plus its filters. */
export interface ListingQuery<V extends ListingView = ListingView> extends ListingFilters {
  view: V;
}

/**
 * The query string in the site's canonical order, so the site does not answer with a 301.
 * Verified from the site's own redirects (2026-11-20):
 * `set, scrn, sort, vid, plat, series, tag, hex, text`.
 */
function listingQueryString(q: ListingQuery): string {
  const params: [string, string][] = [["set", String(SET_PARAM[q.view])]];
  if (q.scrn !== undefined) params.push(["scrn", String(q.scrn)]);
  if (q.sort) params.push(["sort", String(q.sort)]);
  if (q.vid) params.push(["vid", "1"]);
  if (q.plat !== undefined) params.push(["plat", String(q.plat)]);
  if (q.series !== undefined) params.push(["series", String(q.series)]);
  if (q.tags?.length) params.push(["tag", canonicalTags(q.tags).join(",")]);
  if (q.hex) params.push(["hex", q.hex]);
  if (q.text) params.push(["text", encodeURIComponent(q.text)]);
  return params.map(([k, v]) => `${k}=${v}`).join("&");
}

export function canonicalTags(tags: number[]): number[] {
  return [...new Set(tags)].sort((a, b) => a - b);
}

/** Page 1 of a listing; also the human-facing link to it. Every listing link is built here. */
export function listingPageUrl(q: ListingQuery): string {
  return `${SITE_ORIGIN}/?${listingQueryString(q)}`;
}

export interface ListingScreen {
  imageId: number;
  gameId: number;
  gameName: string;
  /** Thumbnail JPEG; for videos, the poster frame. */
  thumbUrl: string;
  /** Full-size JPEG; videos have no full-size still, so this is their poster. */
  imageUrl: string;
  width?: number;
  height?: number;
  isVideo: boolean;
  /** MP4, videos only. */
  videoUrl?: string;
}

export interface ListingGame {
  gameId: number;
  name: string;
  /** Release year; the site shows it only when sorting by release date. */
  year?: number;
  logoUrl?: string;
  url: string;
}

/** The item each view lists. */
export interface ListingItems {
  games: ListingGame;
  screens: ListingScreen;
}

export interface ListingPage<T> {
  /** Total matches (`var totalimages`). */
  total: number;
  items: T[];
  /** Offset of the next page (`var currScreen`), or null at the end of the list. */
  nextOffset: number | null;
  /** The series' name from the page's series menu, when the query has a series. */
  seriesName?: string;
}

type ItemParser<T> = (root: HTMLElement, url: string) => T[];

const ITEM_PARSERS: { [V in ListingView]: ItemParser<ListingItems[V]> } = {
  games: parseGameItems,
  screens: parseScreenItems,
};

/** Page 1 of a listing. Cached for 24 hours (`listing`) under the URL asked for, also when the site redirected. */
export function fetchFirstPage<V extends ListingView>(
  fetcher: SiteFetcher,
  q: ListingQuery<V>,
): Promise<ListingPage<ListingItems[V]>> {
  const requested = listingPageUrl(q);
  return fetcher.cached("listing", requested, () => loadFirstPage(fetcher, requested, q, ITEM_PARSERS[q.view]));
}

async function loadFirstPage<T>(
  fetcher: SiteFetcher,
  requested: string,
  q: ListingQuery,
  parseItems: ItemParser<T>,
): Promise<ListingPage<T>> {
  let url = requested;
  let res = await fetcher.getPage(url);
  // The site redirects a non-canonical query to its canonical form on `/?`. Follow that
  // once; never follow a redirect anywhere else (e.g. `index.php`, always challenged).
  const target = res.status >= 300 && res.status < 400 ? canonicalRedirect(res.headers.location) : undefined;
  if (target) {
    url = target;
    res = await fetcher.getPage(url);
  }
  if (res.status !== 200) throw new SiteHttpError(url, res.status);

  const root = parse(res.body);
  const total = parseTotal(res.body, url);
  const items = parseItems(root, url);
  if (total > 0 && items.length === 0) throw new ParseError(url, `the page reports ${total} matches but lists no items`);
  const page: ListingPage<T> = { total, items, nextOffset: parseNextOffset(res.body, total) };
  if (q.series !== undefined) {
    const name = seriesNameFromMenu(root, q.series);
    if (name) page.seriesName = name;
  }
  return page;
}

/**
 * A later page of a listing: `queryScreens.php?<canonical query>&curr=<offset>`, an HTML
 * fragment with the items and `var currScreen` but no total, so the caller passes the total
 * it got from page 1. `offset` must be one the site gave as `currScreen` (never 0: `curr=0`
 * answers 500). Past the end the site answers 200 with no items and `currScreen` = `offset`;
 * that is an empty page with `nextOffset: null`, not an error.
 */
export async function fetchLaterPage<V extends ListingView>(
  fetcher: SiteFetcher,
  q: ListingQuery<V>,
  offset: number,
  total: number,
): Promise<ListingPage<ListingItems[V]>> {
  const url = `${SITE_ORIGIN}/queryScreens.php?${listingQueryString(q)}&curr=${offset}`;
  const parseItems = ITEM_PARSERS[q.view];
  // Cached for 24 hours (`listing`) like page 1; the end test below depends on the caller's total.
  const { items, currScreen } = await fetcher.cached("listing", url, async () => {
    const html = await fetcher.getHtml(url);
    const next = parseNextOffset(html);
    if (next === null) throw new ParseError(url, "no `var currScreen` offset");
    return { items: parseItems(parse(html), url), currScreen: next };
  });
  const more = items.length > 0 && currScreen > offset && currScreen < total;
  return { total, items, nextOffset: more ? currScreen : null };
}

/** A redirect target on the listing path `/?…`, or undefined. */
function canonicalRedirect(location: string | undefined): string | undefined {
  if (!location) return undefined;
  const target = new URL(location, `${SITE_ORIGIN}/`);
  if (target.origin !== SITE_ORIGIN || target.pathname !== "/" || !target.search) return undefined;
  return target.toString();
}

function parseTotal(html: string, url: string): number {
  const m = /var\s+totalimages\s*=\s*'(\d+)'/.exec(html);
  if (!m) throw new ParseError(url, "no `var totalimages` total");
  return Number(m[1]);
}

/** Next offset from `var currScreen` (page 1 and queryScreens fragments alike); null at the end. */
function parseNextOffset(html: string, total?: number): number | null {
  const m = /var\s+currScreen\s*=\s*'(\d+)'/.exec(html);
  if (!m) return null;
  const next = Number(m[1]);
  return total !== undefined && next >= total ? null : next;
}

/** Screen items: `div.portfolio-item[data-id=<gameId>] > a.galleryimage[data-imageid]`. */
function parseScreenItems(root: HTMLElement, url: string): ListingScreen[] {
  const scope = root.querySelector("#gallery") ?? root;
  const screens: ListingScreen[] = [];
  for (const card of scope.querySelectorAll(".portfolio-item")) {
    const anchor = card.querySelector("a.galleryimage");
    const imageId = Number(anchor?.getAttribute("data-imageid"));
    const href = anchor?.getAttribute("href");
    const thumb = anchor?.getAttribute("data-thumb");
    if (!anchor || !Number.isInteger(imageId) || imageId <= 0 || !href || !thumb) {
      throw new ParseError(url, "a listing card has no a.galleryimage with data-imageid, href and data-thumb");
    }
    const button = card.querySelector("button.button_gamedata");
    const gameId = Number(card.getAttribute("data-id")) || numberParam(button?.getAttribute("data-url"), "id");
    const gameName = cleanText(button) || parse(anchor.getAttribute("data-title") ?? "").querySelector("a")?.text.trim();
    if (!gameId || !gameName) throw new ParseError(url, `listing card ${imageId} names no game`);

    const isVideo = anchor.classList.contains("videoclass") || /\.mp4(\?|$)/i.test(href);
    const thumbUrl = siteUrl(thumb);
    const screen: ListingScreen = {
      imageId,
      gameId,
      gameName,
      thumbUrl,
      imageUrl: isVideo ? thumbUrl : siteUrl(href),
      isVideo,
    };
    const size = /^(\d+)x(\d+)$/.exec(anchor.getAttribute("data-size")?.trim() ?? "");
    if (size) {
      screen.width = Number(size[1]);
      screen.height = Number(size[2]);
    }
    if (isVideo) screen.videoUrl = siteUrl(href);
    screens.push(screen);
  }
  return screens;
}

/** Games grid items: `a.clickItem[href=gameData.php?id=]` with a logo `img[data-src]` and `p.card-text`. */
function parseGameItems(root: HTMLElement, url: string): ListingGame[] {
  const scope = root.querySelector("#gallery") ?? root;
  const games: ListingGame[] = [];
  for (const link of scope.querySelectorAll('a.clickItem[href*="gameData.php?id="]')) {
    const gameId = numberParam(link.getAttribute("href"), "id");
    const label = link.querySelector("p.card-text");
    // Release-date sorts append the year: `Hades II<br><span>2025</span>`.
    const name = label?.childNodes
      .filter((n) => n.nodeType === 3)
      .map((n) => n.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!gameId || !name) throw new ParseError(url, "a games-grid card has no game ID or name");
    const yearText = label?.querySelector("span")?.text.trim() ?? "";
    const img = link.querySelector("img");
    const logo = img?.getAttribute("data-src") || img?.getAttribute("src");
    games.push({
      gameId,
      name,
      ...(/^\d{4}$/.test(yearText) ? { year: Number(yearText) } : {}),
      ...(logo ? { logoUrl: siteUrl(logo) } : {}),
      url: gameUrl(gameId),
    });
  }
  return games;
}

/** Every listing page carries the full series menu (`a.filterDiv_series_opt[href*=series=<id>]`). */
function seriesNameFromMenu(root: HTMLElement, seriesId: number): string | undefined {
  for (const a of root.querySelectorAll("a.filterDiv_series_opt")) {
    if (numberParam(a.getAttribute("href"), "series") === seriesId) {
      const name = cleanText(a);
      if (name) return name;
    }
  }
  return undefined;
}
