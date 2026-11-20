import { HTMLElement, parse } from "node-html-parser";
import { ParseError, SiteHttpError, UnknownGameError } from "../errors.js";
import type { ImageRecord, ScreenTypeRef } from "../images/registry.js";
import type { Taxonomy } from "../taxonomy/taxonomy.js";
import type { SiteFetcher } from "./fetcher.js";
import { SITE_ORIGIN, absoluteUrl, gameUrl } from "./urls.js";

export interface IdName {
  id: number;
  name: string;
}

export interface RelatedGame extends IdName {
  logoUrl?: string;
  url: string;
}

/** One appearance of a screen under an Overview section heading. */
export interface SectionEntry {
  imageId: number;
  /** Screen types as listed on this card (a screen repeated in another section may list others). */
  screenTypes: ScreenTypeRef[];
  /** Videos: seconds into the video this card points at. */
  timestamp?: number;
}

export interface GameSection {
  title: string;
  entries: SectionEntry[];
}

/** A game's main page (`gameData.php?id=`): metadata plus the Overview tab. */
export interface GameOverview {
  id: number;
  name: string;
  year: number | null;
  platform?: IdName;
  series?: IdName;
  contributor?: { name: string; url?: string };
  /** Tag badges grouped by taxonomy dimension (e.g. "genre", "age_rating"). */
  tags: Record<string, IdName[]>;
  related: RelatedGame[];
  youtubeUrl?: string;
  /** The page's hero image (a full screenshot). The page carries no logo for the game itself. */
  headerImageUrl?: string;
  url: string;
  sections: GameSection[];
  /** Every Overview screen once (deduplicated by image ID, screen types merged across sections). */
  images: ImageRecord[];
}

export function gamePageEndpoint(gameId: number): string {
  return gameUrl(gameId);
}

/** `taxonomy` names the dimension of tag badges the page does not label. */
export async function fetchGameOverview(
  fetcher: SiteFetcher,
  taxonomy: Taxonomy,
  gameId: number,
): Promise<GameOverview> {
  const url = gamePageEndpoint(gameId);
  return fetcher.cached("game", url, async () => {
    const res = await fetcher.getPage(url);
    // A nonexistent ID answers 302 -> index.php (never followed: /index.php is challenged).
    if (res.status === 404 || (res.status >= 300 && res.status < 400 && redirectsHome(res.headers.location))) {
      throw new UnknownGameError(gameId, url);
    }
    if (res.status !== 200) throw new SiteHttpError(url, res.status);
    return parseGamePage(res.body, gameId, url, taxonomy);
  });
}

/** True when a redirect points at the site's homepage (`index.php`, `/`). */
function redirectsHome(location: string | undefined): boolean {
  if (!location) return false;
  const target = new URL(location, `${SITE_ORIGIN}/`);
  return target.origin === SITE_ORIGIN && /^\/(index\.php)?$/.test(target.pathname);
}

/** Badge CSS class -> taxonomy dimension (same keys as the taxonomy). */
const BADGE_DIMENSIONS: Record<string, string> = {
  badge_1: "genre",
  badge_2: "game_aesthetic",
  badge_3: "camera",
  badge_4: "theme",
  badge_5: "controls_display",
  badge_6: "ui_style",
};

function parseGamePage(html: string, gameId: number, url: string, taxonomy: Taxonomy): GameOverview {
  const root = parse(html);
  const header = root.querySelector("#headerContent");
  const name = header?.querySelector("span.heading3")?.text.replace(/\s+/g, " ").trim();
  if (!header || !name) throw new ParseError(url, "no game title in #headerContent span.heading3");

  const game: GameOverview = {
    id: gameId,
    name,
    year: null,
    tags: {},
    related: [],
    url,
    sections: [],
    images: [],
  };

  for (const span of header.querySelectorAll("span.font_roboto_header_lg")) {
    const text = span.text.trim();
    if (/^\d{4}$/.test(text)) game.year = Number(text);
  }

  // The series link also carries `plat=0`: the platform link is the one without `series=`.
  const platformLink = header
    .querySelectorAll('a[href*="plat="]')
    .find((a) => !/[?&]series=/.test(a.getAttribute("href") ?? ""));
  const platformId = numberParam(platformLink?.getAttribute("href"), "plat");
  if (platformLink && platformId !== undefined) game.platform = { id: platformId, name: cleanText(platformLink) };

  const seriesLink = header.querySelector('a[href*="series="]');
  const seriesId = numberParam(seriesLink?.getAttribute("href"), "series");
  if (seriesLink && seriesId !== undefined) {
    game.series = { id: seriesId, name: cleanText(seriesLink).replace(/\s+series$/i, "") };
  }

  const contributorBox = header.querySelectorAll("div").find((d) => /^\s*Contributor:/i.test(d.text));
  const contributorName = contributorBox?.querySelector("b")?.text.trim();
  if (contributorBox && contributorName) {
    const link = closest(contributorBox, (a) => a.tagName === "A")?.getAttribute("href");
    game.contributor = { name: contributorName, ...(link ? { url: link } : {}) };
  }

  game.tags = parseTags(root, taxonomy);
  game.related = parseRelated(root);

  const youtubeSrc = root.querySelector("#content_youtube iframe")?.getAttribute("src") ?? "";
  const youtubeId = /\/embed\/([\w-]+)/.exec(youtubeSrc)?.[1];
  if (youtubeId) game.youtubeUrl = `https://www.youtube.com/watch?v=${youtubeId}`;

  const heroStyle = root.querySelector("#GameDataHeader")?.getAttribute("style") ?? "";
  const hero = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(heroStyle)?.[1];
  if (hero) game.headerImageUrl = absoluteUrl(hero);

  parseOverview(root, game, url);
  return game;
}

function parseTags(root: HTMLElement, taxonomy: Taxonomy): Record<string, IdName[]> {
  const dimensionOfTag = (id: number) => taxonomy.tagDimension(id);
  const container = root.querySelector(".gamedata_badgecontainer");
  const tags: Record<string, IdName[]> = {};
  if (!container) return tags;
  const add = (dimension: string, tag: IdName) => {
    const list = (tags[dimension] ??= []);
    if (!list.some((t) => t.id === tag.id)) list.push(tag);
  };

  // Age ratings are image-only badges; their names come from the page's own filter menu.
  let menuNames: Map<number, string> | undefined;
  for (const el of container.querySelectorAll("[onclick]")) {
    const id = tagIdOf(el.getAttribute("onclick"));
    if (id === undefined) continue;
    const badge = el.querySelector(".newFilterBadge");
    if (badge) {
      const badgeClass = badge.classList.value.find((c) => c in BADGE_DIMENSIONS);
      const dimension = (badgeClass && BADGE_DIMENSIONS[badgeClass]) || dimensionOfTag(id) || "other";
      add(dimension, { id, name: cleanText(badge) });
    } else if (el.tagName === "IMG") {
      menuNames ??= tagNamesFromMenus(root, container);
      const dimension = /badges\/ESRB\//i.test(el.getAttribute("src") ?? "") ? "age_rating" : dimensionOfTag(id) ?? "other";
      add(dimension, { id, name: menuNames.get(id) ?? `Tag ${id}` });
    }
  }
  return tags;
}

/** Tag names from the filter menus every page carries (`onclick="...tag=32'">ESRB Teen</div>`). */
function tagNamesFromMenus(root: HTMLElement, exclude: HTMLElement): Map<number, string> {
  const names = new Map<number, string>();
  for (const el of root.querySelectorAll("[onclick]")) {
    if (closest(el, (a) => a === exclude)) continue;
    const id = tagIdOf(el.getAttribute("onclick"));
    const text = cleanText(el);
    if (id !== undefined && text && !names.has(id)) names.set(id, text);
  }
  return names;
}

function parseRelated(root: HTMLElement): RelatedGame[] {
  const related: RelatedGame[] = [];
  for (const link of root.querySelectorAll('a.clickItem[href*="gameData.php?id="]')) {
    const id = numberParam(link.getAttribute("href"), "id");
    const card = closest(link, (a) => a.classList.contains("card"));
    const name = card?.querySelector("p.card-text")?.text.trim();
    if (id === undefined || !name || related.some((r) => r.id === id)) continue;
    const logo = link.querySelector("img")?.getAttribute("data-src") ?? link.querySelector("img")?.getAttribute("src");
    related.push({ id, name, ...(logo ? { logoUrl: absoluteUrl(logo) } : {}), url: gameUrl(id) });
  }
  return related;
}

function parseOverview(root: HTMLElement, game: GameOverview, url: string): void {
  const gallery = root.querySelector("#content_main .gallery");
  if (!gallery) throw new ParseError(url, "no Overview gallery (#content_main .gallery)");

  const images = new Map<number, ImageRecord>();
  let section: GameSection | undefined;
  for (const el of gallery.querySelectorAll("h4.gamedata_category, .portfolio-item")) {
    if (el.tagName === "H4") {
      section = { title: cleanText(el), entries: [] };
      game.sections.push(section);
      continue;
    }
    const anchor = el.querySelector("a.galleryimage");
    const imageId = Number(anchor?.getAttribute("data-imageid"));
    const href = anchor?.getAttribute("href");
    const thumb = anchor?.getAttribute("data-thumb");
    if (!anchor || !Number.isInteger(imageId) || imageId <= 0 || !href || !thumb) {
      throw new ParseError(url, "an Overview card has no a.galleryimage with data-imageid, href and data-thumb");
    }
    if (!section) {
      section = { title: "Overview", entries: [] };
      game.sections.push(section);
    }

    const screenTypes: ScreenTypeRef[] = [];
    for (const button of el.querySelectorAll("button.uxbtn")) {
      const id = numberParam(button.getAttribute("data-url"), "scrn") ?? numberParam(button.getAttribute("onclick"), "scrn");
      const name = cleanText(button);
      if (id !== undefined && name && !screenTypes.some((s) => s.id === id)) screenTypes.push({ id, name });
    }
    const entry: SectionEntry = { imageId, screenTypes };
    const timestamp = Number.parseFloat(anchor.getAttribute("data-timestamp") ?? "");
    if (Number.isFinite(timestamp)) entry.timestamp = timestamp;
    section.entries.push(entry);

    const known = images.get(imageId);
    if (known) {
      for (const type of screenTypes) if (!known.screenTypes!.some((s) => s.id === type.id)) known.screenTypes!.push(type);
      continue;
    }
    const isVideo = anchor.classList.contains("videoclass") || /\.mp4(\?|$)/i.test(href);
    const thumbUrl = absoluteUrl(thumb);
    const cardGameId = Number(el.getAttribute("data-id"));
    const image: ImageRecord = {
      imageId,
      gameId: Number.isInteger(cardGameId) && cardGameId > 0 ? cardGameId : game.id,
      gameName: game.name,
      thumbUrl,
      imageUrl: isVideo ? thumbUrl : absoluteUrl(href),
      isVideo,
      screenTypes: [...screenTypes],
    };
    const size = /^(\d+)x(\d+)$/.exec(anchor.getAttribute("data-size")?.trim() ?? "");
    if (size) {
      image.width = Number(size[1]);
      image.height = Number(size[2]);
    }
    if (isVideo) image.videoUrl = absoluteUrl(href);
    images.set(imageId, image);
  }
  game.images = [...images.values()];
}

function cleanText(el: HTMLElement): string {
  return el.text.replace(/\s+/g, " ").trim();
}

function tagIdOf(onclick: string | undefined): number | undefined {
  const m = /[?&]tag=(\d+)/.exec(onclick ?? "");
  return m ? Number(m[1]) : undefined;
}

function numberParam(href: string | undefined, name: string): number | undefined {
  if (!href) return undefined;
  const m = new RegExp(`[?&]${name}=(\\d+)`).exec(href);
  return m ? Number(m[1]) : undefined;
}

/** Nearest ancestor matching `predicate`. */
function closest(el: HTMLElement, predicate: (ancestor: HTMLElement) => boolean): HTMLElement | undefined {
  for (let cur = el.parentNode; cur instanceof HTMLElement; cur = cur.parentNode) {
    if (predicate(cur)) return cur;
  }
  return undefined;
}
