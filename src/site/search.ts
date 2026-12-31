import { HTMLElement, parse } from "node-html-parser";
import { ParseError, SiteHttpError } from "../errors.js";
import type { Taxonomy } from "../taxonomy/taxonomy.js";
import type { SiteFetcher } from "./fetcher.js";
import { listingPageUrl } from "./listing.js";
import { SITE_ORIGIN, absoluteUrl, gameUrl } from "./urls.js";

export interface SearchGame {
  id: number;
  name: string;
  year: number | null;
  logoUrl?: string;
  youtubeUrl?: string;
  url: string;
}

export interface SearchNamedLink {
  id: number;
  name: string;
  url: string;
}

export interface SearchFilter extends SearchNamedLink {
  /** Taxonomy dimension, e.g. "ui_style"; "unknown" if the tag ID is not in the taxonomy. */
  dimension: string;
}

export interface SearchColour {
  /** "hex" = exact colour, "group" = hue + shade group. */
  kind: "hex" | "group";
  /** The site's `hex=` filter value, e.g. "ff0000-1-0" or "1-1-0". */
  hexFilter: string;
  label: string;
  url: string;
}

export interface SearchResult {
  query: string;
  games: SearchGame[];
  series: SearchNamedLink[];
  screenTypes: SearchNamedLink[];
  filters: SearchFilter[];
  colours: SearchColour[];
  /** Screenshots whose OCR text contains the query (0 when the site lists none). */
  textMatchCount: number;
  /** Site page listing those screenshots. */
  searchUrl: string;
}

const HEX_QUERY = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** The query sent to search.php: trimmed, `#` stripped from hex colours. */
export function normaliseSearchQuery(query: string): string {
  const q = query.trim();
  const hex = HEX_QUERY.exec(q);
  return hex ? hex[1]! : q;
}

export function searchEndpoint(query: string): string {
  return `${SITE_ORIGIN}/search.php?t=${encodeURIComponent(query)}`;
}

/** `taxonomy` labels filter rows with their dimension (the site does not say which). */
export async function searchSite(fetcher: SiteFetcher, taxonomy: Taxonomy, rawQuery: string): Promise<SearchResult> {
  const query = normaliseSearchQuery(rawQuery);
  const url = searchEndpoint(query);
  return fetcher.cached("search", url, async () => {
    const res = await fetcher.getPage(url);
    // Hex queries currently answer HTTP 500 after printing their colour rows; accept any
    // body that parses as search results (and cache it like any result), reject other non-200s.
    const parsed = parseSearchHtml(res.body, url, query, res.status === 200, taxonomy);
    if (!parsed) throw new SiteHttpError(url, res.status);
    return parsed;
  });
}

/**
 * Returns null when a non-200 body has no search rows (caller reports the HTTP error).
 * Throws ParseError when a 200 body does not look like search results at all.
 */
function parseSearchHtml(
  html: string,
  url: string,
  query: string,
  ok: boolean,
  taxonomy: Taxonomy,
): SearchResult | null {
  const root = parse(html);
  const rows = root.querySelectorAll("div.search_result");
  const container = root.querySelector(".search_results_ajax");

  if (rows.length === 0) {
    if (!ok) return null;
    const emptyNotice = container?.querySelector("h4")?.text.toLowerCase().includes("no games or tags found");
    if (!container || !emptyNotice) {
      throw new ParseError(url, "no div.search_result rows and no 'No games or tags found' notice");
    }
  }

  const result: SearchResult = {
    query,
    games: [],
    series: [],
    screenTypes: [],
    filters: [],
    colours: [],
    textMatchCount: 0,
    searchUrl: listingPageUrl({ view: "screens", text: query }),
  };

  let recognised = 0;
  for (const row of rows) {
    const link = row.querySelector("a");
    const href = link?.getAttribute("href");
    const labelEl = link?.childNodes.filter((n): n is HTMLElement => n instanceof HTMLElement && n.tagName === "DIV").at(-1);
    const subLabel = labelEl?.querySelector("div")?.text.trim() ?? "";
    if (!link || !href || !labelEl) throw new ParseError(url, "a search row has no link or label");
    const name = ownText(labelEl);
    const params = new URL(href, `${SITE_ORIGIN}/`).searchParams;

    if (/^[\d,]+\s+RESULTS?$/i.test(subLabel)) {
      result.textMatchCount = Number(subLabel.replace(/[^\d]/g, ""));
    } else if (href.startsWith("gameData.php")) {
      const id = intParam(params, "id", url);
      const year = /^\d{4}$/.test(subLabel) ? Number(subLabel) : null;
      const game: SearchGame = { id, name, year, url: gameUrl(id) };
      const logo = /url\(["']?([^"')]+)["']?\)/.exec(row.querySelector(".searchthumb")?.getAttribute("style") ?? "");
      if (logo) game.logoUrl = absoluteUrl(logo[1]!);
      const youtube = row.querySelector("a.youtube_icon")?.getAttribute("href");
      if (youtube) game.youtubeUrl = youtube;
      result.games.push(game);
    } else if (subLabel === "SERIES") {
      const id = intParam(params, "series", url);
      result.series.push({ id, name, url: listingPageUrl({ view: "games", series: id }) });
    } else if (subLabel === "SCREEN TYPE") {
      const id = intParam(params, "scrn", url);
      result.screenTypes.push({ id, name, url: listingPageUrl({ view: "screens", scrn: id }) });
    } else if (subLabel === "SCREEN FILTER") {
      const id = intParam(params, "tag", url);
      result.filters.push({ dimension: taxonomy.tagDimension(id) ?? "unknown", id, name, url: listingPageUrl({ view: "screens", tags: [id] }) });
    } else if (subLabel === "HEX CODE" || subLabel === "GROUP") {
      const hexFilter = params.get("hex");
      if (!hexFilter) throw new ParseError(url, `a ${subLabel} row has no hex= link`);
      const label = labelEl.querySelector("span")?.text.trim() || name;
      result.colours.push({
        kind: subLabel === "HEX CODE" ? "hex" : "group",
        hexFilter,
        label,
        url: listingPageUrl({ view: "screens", hex: hexFilter }),
      });
    } else {
      // An unknown row kind among known ones is skipped: a new kind of suggestion
      // must not break search. If NO row is recognised, the markup changed.
      continue;
    }
    recognised++;
  }
  if (rows.length > 0 && recognised === 0) {
    throw new ParseError(url, `none of the ${rows.length} search rows has a recognised kind`);
  }
  return result;
}

/** Text of an element without its child elements' text ("Hades<div>2018</div>" -> "Hades"). */
function ownText(el: HTMLElement): string {
  return el.childNodes
    .filter((n) => n.nodeType === 3)
    .map((n) => n.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim() || el.text.trim();
}

function intParam(params: URLSearchParams, name: string, url: string): number {
  const value = Number(params.get(name));
  if (!Number.isInteger(value) || value < 0 || params.get(name) === null) {
    throw new ParseError(url, `a search row link has no numeric ${name}=`);
  }
  return value;
}
