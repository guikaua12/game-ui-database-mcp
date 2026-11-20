/**
 * The site's colour lookup, `tooltip_getColourInfo.php?hex=<rrggbb>`: the only JSON endpoint.
 * It maps any hex code to the hue ID and shade ID used by the `hex=<hue>-<shade>-<accent>`
 * listing filter, e.g. `840401` → `{"colourName":"Red (Dark)","hexColourID":1,"hexGroupID":10}`.
 */
import { ParseError } from "../errors.js";
import type { SiteFetcher } from "./fetcher.js";
import { SITE_ORIGIN } from "./urls.js";

export interface ColourInfo {
  /** Lowercase `rrggbb`, no `#`. */
  hex: string;
  hueId: number;
  shadeId: number;
  /** The site's label, e.g. "Red (Dark)". */
  colourName?: string;
}

export async function lookupColour(fetcher: SiteFetcher, hex: string): Promise<ColourInfo> {
  const url = `${SITE_ORIGIN}/tooltip_getColourInfo.php?hex=${hex}`;
  return fetcher.cached("listing", url, async () => parseColourInfo(url, hex, await fetcher.getHtml(url)));
}

function parseColourInfo(url: string, hex: string, body: string): ColourInfo {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw new ParseError(url, "the colour lookup did not answer JSON");
  }
  const hueId = Number(json?.hexColourID);
  const shadeId = Number(json?.hexGroupID);
  if (json?.hexColourID == null || json?.hexGroupID == null || !Number.isInteger(hueId) || !Number.isInteger(shadeId)) {
    throw new ParseError(url, "the colour lookup has no integer hexColourID / hexGroupID");
  }
  const colourName = typeof json.colourName === "string" && json.colourName.trim() ? json.colourName.trim() : undefined;
  return { hex, hueId, shadeId, ...(colourName ? { colourName } : {}) };
}
