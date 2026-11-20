import { HTMLElement, parse } from "node-html-parser";
import { ParseError, SiteHttpError } from "../errors.js";
import type { ImageRecord } from "../images/registry.js";
import type { SiteFetcher } from "./fetcher.js";
import { SITE_ORIGIN, absoluteUrl } from "./urls.js";

/**
 * The game page's lazy-loaded tabs: HUD & Gameplay (`gameData_HUD.php`) and Menu Flow &
 * Animation (`gameData_video.php`). Both answer an HTML fragment: a `.gallery` holding
 * `h4.gamedata_category` headings, each followed by `.portfolio-item` cards. Neither names
 * the game, so records carry only the game ID.
 */

export function hudTabEndpoint(gameId: number): string {
  return `${SITE_ORIGIN}/gameData_HUD.php?id=${gameId}&t=`;
}

export function videoTabEndpoint(gameId: number): string {
  return `${SITE_ORIGIN}/gameData_video.php?id=${gameId}&t=`;
}

export interface HudCrop {
  imageId: number;
  /** The card's picture: the HUD-element crop (`/uploads/uxthumbs/`), else the screenshot's thumbnail. */
  cropUrl: string;
  /** False when the site shows the whole screenshot (or, for a video, a frame) instead of a crop. */
  cropped: boolean;
  /** Videos: seconds into the video where the HUD element shows. */
  timestamp?: number;
}

export interface HudCategory {
  /** The HUD category is a screen type (`h4#ux_<id>`). */
  screenTypeId?: number;
  category: string;
  items: HudCrop[];
}

export interface HudTab {
  categories: HudCategory[];
  /** The full screenshots behind the crops, once each. Screen types unknown (left undefined). */
  images: ImageRecord[];
}

/** The HUD tab, cached for 7 days (`gameTab`) like the game page. */
export async function fetchGameHud(fetcher: SiteFetcher, gameId: number): Promise<HudTab> {
  const url = hudTabEndpoint(gameId);
  return fetcher.cached("gameTab", url, async () => parseHudTab(await fetchTab(fetcher, url), url, gameId));
}

function parseHudTab(html: string, url: string, gameId: number): HudTab {
  const tab: HudTab = { categories: [], images: [] };
  const images = new Map<number, ImageRecord>();
  let category: HudCategory | undefined;
  for (const el of tabElements(html, url)) {
    if (el.tagName === "H4") {
      const id = /^ux_(\d+)$/.exec(el.getAttribute("id") ?? "")?.[1];
      category = { ...(id ? { screenTypeId: Number(id) } : {}), category: cleanText(el), items: [] };
      tab.categories.push(category);
      continue;
    }
    const card = parseCard(el, url, gameId);
    if (!category) {
      category = { category: "HUD", items: [] };
      tab.categories.push(category);
    }
    const src = el.querySelector("img.imgcard")?.getAttribute("src");
    const cropUrl = src ? siteUrl(src) : card.record.thumbUrl;
    const crop: HudCrop = { imageId: card.record.imageId, cropUrl, cropped: /\/uploads\/uxthumbs\//.test(cropUrl) };
    if (card.timestamp !== undefined) crop.timestamp = card.timestamp;
    category.items.push(crop);
    if (!images.has(card.record.imageId)) images.set(card.record.imageId, card.record);
  }
  tab.images = [...images.values()];
  return tab;
}

export interface VideoMoment {
  /** The tab section, e.g. "Screen Transitions" or "Looping Effects". */
  section: string;
  /** Seconds into the video. */
  timestamp: number;
  /** Poster frame at that moment. */
  posterUrl: string;
  /** Video transition/animation tags (`tag=` buttons). */
  tags: { id: number; name: string }[];
}

export interface TabVideo {
  imageId: number;
  /** Every tab section the video appears in, in page order. */
  sections: string[];
  moments: VideoMoment[];
}

export interface VideoTab {
  videos: TabVideo[];
  /**
   * One record per video, its poster from the whole-video card (no timestamp) when the tab
   * has one. Screen types are left undefined: the tab's `scrn=` buttons pair alphabetically
   * sorted labels with numerically sorted IDs.
   */
  images: ImageRecord[];
  /** Videos the tab shows only as moments: their poster is a moment's frame, weaker than any other sighting. */
  momentOnly: Set<number>;
}

/** The video tab, cached for 7 days (`gameTab`) like the game page. */
export async function fetchGameVideos(fetcher: SiteFetcher, gameId: number): Promise<VideoTab> {
  const url = videoTabEndpoint(gameId);
  // Cache entries are JSON: `momentOnly` is stored as an array.
  const tab = await fetcher.cached("gameTab", url, async () => {
    const parsed = parseVideoTab(await fetchTab(fetcher, url), url, gameId);
    return { ...parsed, momentOnly: [...parsed.momentOnly] };
  });
  return { ...tab, momentOnly: new Set(tab.momentOnly) };
}

function parseVideoTab(html: string, url: string, gameId: number): VideoTab {
  const videos = new Map<number, TabVideo>();
  const images = new Map<number, ImageRecord>();
  const momentOnly = new Set<number>();
  let section = "Videos";
  for (const el of tabElements(html, url)) {
    if (el.tagName === "H4") {
      section = cleanText(el);
      continue;
    }
    const { record, timestamp } = parseCard(el, url, gameId);
    if (!record.isVideo) throw new ParseError(url, `video tab card ${record.imageId} is not a video`);
    let video = videos.get(record.imageId);
    if (!video) {
      video = { imageId: record.imageId, sections: [], moments: [] };
      videos.set(record.imageId, video);
    }
    if (!video.sections.includes(section)) video.sections.push(section);

    const isMoment = timestamp !== undefined;
    if (isMoment) {
      const tags: VideoMoment["tags"] = [];
      for (const button of el.querySelectorAll("button.uxbtn")) {
        const id = /[?&]tag=(\d+)/.exec(button.getAttribute("data-url") ?? "")?.[1];
        if (id) tags.push({ id: Number(id), name: cleanText(button) });
      }
      video.moments.push({ section, timestamp, posterUrl: record.thumbUrl, tags });
    }
    // First whole-video card wins; a moment card only stands in until one shows up.
    if (!images.has(record.imageId) || (!isMoment && momentOnly.has(record.imageId))) {
      images.set(record.imageId, record);
      if (isMoment) momentOnly.add(record.imageId);
      else momentOnly.delete(record.imageId);
    }
  }
  return { videos: [...videos.values()], images: [...images.values()], momentOnly };
}

async function fetchTab(fetcher: SiteFetcher, url: string): Promise<string> {
  const res = await fetcher.getPage(url);
  if (res.status !== 200) throw new SiteHttpError(url, res.status);
  return res.body;
}

/** Headings and cards in document order. The fragments have stray closing tags, so cards are
 *  collected from the whole fragment rather than from inside `.gallery`. */
function tabElements(html: string, url: string): HTMLElement[] {
  const root = parse(html);
  if (!root.querySelector(".gallery")) throw new ParseError(url, "no .gallery in the tab fragment");
  return root.querySelectorAll("h4.gamedata_category, .portfolio-item");
}

interface Card {
  record: ImageRecord;
  /** `data-timestamp`: seconds into the video (video cards that point at a moment). */
  timestamp?: number;
}

function parseCard(el: HTMLElement, url: string, gameId: number): Card {
  const anchor = el.querySelector("a.galleryimage");
  const imageId = Number(anchor?.getAttribute("data-imageid"));
  const href = anchor?.getAttribute("href");
  const thumb = anchor?.getAttribute("data-thumb");
  if (!anchor || !Number.isInteger(imageId) || imageId <= 0 || !href || !thumb) {
    throw new ParseError(url, "a tab card has no a.galleryimage with data-imageid, href and data-thumb");
  }
  const isVideo = anchor.classList.contains("videoclass") || /\.mp4(\?|$)/i.test(href);
  const thumbUrl = siteUrl(thumb);
  const cardGameId = Number(el.getAttribute("data-id"));
  const record: ImageRecord = {
    imageId,
    gameId: Number.isInteger(cardGameId) && cardGameId > 0 ? cardGameId : gameId,
    thumbUrl,
    imageUrl: isVideo ? thumbUrl : siteUrl(href),
    isVideo,
  };
  const size = /^(\d+)x(\d+)$/.exec(anchor.getAttribute("data-size")?.trim() ?? "");
  if (size) {
    record.width = Number(size[1]);
    record.height = Number(size[2]);
  }
  if (isVideo) record.videoUrl = siteUrl(href);
  const timestamp = Number.parseFloat(anchor.getAttribute("data-timestamp") ?? "");
  return { record, ...(Number.isFinite(timestamp) ? { timestamp } : {}) };
}

/** Absolute site URL with duplicate slashes collapsed (the HUD tab writes `.com//uploads/…`;
 *  the single-slash form serves the same file). */
function siteUrl(href: string): string {
  const url = new URL(absoluteUrl(href));
  url.pathname = url.pathname.replace(/\/{2,}/g, "/");
  return url.toString();
}

function cleanText(el: HTMLElement): string {
  return el.text.replace(/\s+/g, " ").trim();
}
