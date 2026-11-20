import { HTMLElement, parse } from "node-html-parser";
import { ParseError, SiteHttpError } from "../errors.js";
import type { Taxonomy } from "../taxonomy/taxonomy.js";
import type { SiteFetcher } from "./fetcher.js";
import { SITE_ORIGIN, absoluteUrl } from "./urls.js";

export interface PaletteColour {
  /** Six lowercase hex digits, no '#'. */
  hex: string;
  /** Hue name (e.g. "Aqua"); absent for neutral colours the site leaves unnamed. */
  colourName?: string;
  /** Shade name (e.g. "Dullest"); absent when the site leaves it unnamed. */
  shadeName?: string;
  /** Hue ID (the A in the `hex=A-B-C` filter). */
  hueId: number;
  /** Shade ID (the B in the `hex=A-B-C` filter). */
  shadeId: number;
  /** The site's share of the image, in percent. */
  percent: number;
  accent: boolean;
}

export interface VisualTag {
  id: number;
  /** The tag's filter name (from the taxonomy: the page itself names none), when known. */
  name?: string;
  /** Taxonomy dimension of the tag (e.g. "ui_elements"), when known. */
  dimension?: string;
  description: string;
}

export interface InspectorScreenType {
  id: number;
  name: string;
  description: string;
  /** Videos: a still of the moment this screen type appears. */
  frameUrl?: string;
}

/** What `galleryscript/inspector.php?id=` says about one screen. No game or image URL: the page has none. */
export interface InspectorDetails {
  imageId: number;
  /** Video inspector pages have no palette, harmony or text. */
  isVideo: boolean;
  palette: PaletteColour[];
  harmony?: string;
  harmonyDescription?: string;
  visualTags: VisualTag[];
  screenTypes: InspectorScreenType[];
  /** OCR text, one detected line per line; "" when the screen has none. */
  text: string;
}

export function inspectorUrl(imageId: number): string {
  return `${SITE_ORIGIN}/galleryscript/inspector.php?id=${imageId}`;
}

/**
 * `undefined` = the site has no image with this ID. `taxonomy` names the visual-property
 * tags (the page only links them by ID and describes them in a sentence).
 */
export async function fetchInspector(
  fetcher: SiteFetcher,
  taxonomy: Taxonomy,
  imageId: number,
): Promise<InspectorDetails | undefined> {
  const url = inspectorUrl(imageId);
  // An unknown ID (`undefined`) is not cached: the next call asks the site again.
  return fetcher.cached("inspector", url, async () => {
    const res = await fetcher.getPage(url);
    if (res.status !== 200) throw new SiteHttpError(url, res.status);
    return parseInspector(res.body, imageId, url, taxonomy);
  });
}

function parseInspector(html: string, imageId: number, url: string, taxonomy: Taxonomy): InspectorDetails | undefined {
  const root = parse(html);
  // Every real screen (still or video) has the screen-type container, possibly empty.
  // An unknown ID answers 200 with a still's page cut off right after the palette box opens.
  if (!root.querySelector("#inspector_screentypes_data")) {
    if (root.querySelector("#pills-tabContent")) return undefined;
    throw new ParseError(url, "no screen types container (#inspector_screentypes_data)");
  }

  return {
    imageId,
    // Stills get a "Hover over words" (fa-font) hint box, videos a "scrub through frames" (fa-film) one.
    isVideo: !!root.querySelector(".alert .fa-film"),
    palette: parsePalette(root, url),
    ...parseHarmony(root),
    visualTags: parseVisualTags(root, taxonomy),
    screenTypes: parseScreenTypes(root),
    text: parseText(root),
  };
}

/** The palette bar; the `#inspector_hexrows` list below it carries shifted, wrong names. */
function parsePalette(root: HTMLElement, url: string): PaletteColour[] {
  return root.querySelectorAll(".hexSquare_Inspector").map((el) => {
    const hex = (el.getAttribute("data-hex") ?? "").trim().toLowerCase();
    const hueId = Number(el.getAttribute("data-colourid"));
    const shadeId = Number(el.getAttribute("data-groupid"));
    const percent = Number.parseFloat(el.getAttribute("data-percent") ?? "");
    if (!/^[0-9a-f]{6}$/.test(hex) || !Number.isInteger(hueId) || !Number.isInteger(shadeId) || !Number.isFinite(percent)) {
      throw new ParseError(url, "a palette swatch lacks data-hex, data-colourid, data-groupid or data-percent");
    }
    const colourName = el.getAttribute("data-hexcolourname")?.trim();
    const shadeName = el.getAttribute("data-hexgroupname")?.trim();
    return {
      hex,
      ...(colourName ? { colourName } : {}),
      ...(shadeName ? { shadeName } : {}),
      hueId,
      shadeId,
      percent,
      accent: el.getAttribute("data-accent") === "1",
    };
  });
}

function parseHarmony(root: HTMLElement): Pick<InspectorDetails, "harmony" | "harmonyDescription"> {
  const container = root.querySelector("#inspector_harmony .harmonyContainer");
  const harmony = container?.querySelector(".harmonyName b")?.text.trim();
  const description = container && cleanText(container.querySelector(".harmonyDescription"));
  return { ...(harmony ? { harmony } : {}), ...(description ? { harmonyDescription: description } : {}) };
}

function parseVisualTags(root: HTMLElement, taxonomy: Taxonomy): VisualTag[] {
  const tags: VisualTag[] = [];
  for (const el of root.querySelectorAll("#inspector_properties_data .inspectorlink")) {
    const id = numberParam(el.getAttribute("onclick"), "tag");
    const description = cleanText(el.querySelector("span"));
    if (id === undefined || tags.some((t) => t.id === id)) continue;
    const known = knownTag(taxonomy, id);
    tags.push({ id, ...(known ? { name: known.name, dimension: known.dimension } : {}), description });
  }
  return tags;
}

function parseScreenTypes(root: HTMLElement): InspectorScreenType[] {
  const types: InspectorScreenType[] = [];
  for (const el of root.querySelectorAll("#inspector_screentypes_data .inspectorlink")) {
    const id = numberParam(el.getAttribute("onclick"), "scrn");
    const name = cleanText(el.querySelector("span:not(.description)"));
    if (id === undefined || !name || types.some((t) => t.id === id)) continue;
    const frame = el.querySelector("img")?.getAttribute("src");
    const description = cleanText(el.querySelector(".description"));
    types.push({ id, name, description, ...(frame ? { frameUrl: absoluteUrl(frame) } : {}) });
  }
  return types;
}

/** OCR lines are separated by `<br>`. */
function parseText(root: HTMLElement): string {
  const box = root.querySelector("#inspector_text");
  if (!box) return "";
  return box.innerHTML
    .split(/<br\s*\/?>/i)
    .map((line) => parse(line).text.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function knownTag(taxonomy: Taxonomy, id: number): { name: string; dimension: string } | undefined {
  try {
    const tag = taxonomy.resolve(id, "tag");
    return tag.known ? tag : undefined;
  } catch {
    return undefined; // an ID in several tag dimensions: leave it unnamed rather than guess
  }
}

function cleanText(el: HTMLElement | null | undefined): string {
  return el ? el.text.replace(/\s+/g, " ").trim() : "";
}

function numberParam(href: string | undefined, name: string): number | undefined {
  const m = new RegExp(`[?&]${name}=(\\d+)`).exec(href ?? "");
  return m ? Number(m[1]) : undefined;
}
