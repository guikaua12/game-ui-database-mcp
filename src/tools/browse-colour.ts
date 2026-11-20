/**
 * The browse tools' `colour` filter (#8) → the site's `hex` listing parameter.
 *
 * Verified against the site's own links and listings (docs/research/README.md, ticket #8):
 *  - group mode `hex=<hueId>-<shadeId>-<accent>`: accent 1 = accent colours only, 0 = any;
 *  - hex-code mode `hex=<rrggbb>-1-<accent>`: the site's "Search for #hex" button (`-1-2`);
 *  - a hex code without `exact` goes through the colour lookup to its hue and shade.
 */
import { z } from "zod";
import { InvalidArgumentsError } from "../errors.js";
import { lookupColour } from "../site/colour.js";
import type { SiteFetcher } from "../site/fetcher.js";
import type { ResolvedFilter, Taxonomy } from "../taxonomy/taxonomy.js";

const nameOrId = z.union([z.string().trim().min(1), z.number().int().nonnegative()]);

export const colourInputSchema = z
  .object({
    hue: nameOrId
      .optional()
      .describe("Hue by name or ID: Red, Amber, Bronze, Orange, Yellow, Lime, Green, Teal, Aqua, Blue, Purple, " +
        "Magenta, Pink, Neutral, All Warm Hues, All Cool Hues."),
    shade: nameOrId
      .optional()
      .describe("Shade of the hue by name or ID (e.g. Neon, Pure, Deep, Dark, Light Pastel; list_filters " +
        "dimension colour_shade). Without one, the site's own hue link is used: shade 1, Neon."),
    hex: z
      .string()
      .optional()
      .describe("Any colour as a hex code, e.g. '#3fa9f5'. Converted to the site's hue and shade, unless exact."),
    exact: z
      .boolean()
      .optional()
      .describe(
        "With hex: search screens containing this hex code and close variants (the site's 'Search for #hex', " +
          "a broad match) instead of its hue and shade group.",
      ),
    accentOnly: z.boolean().optional().describe("Only screens where the colour is an accent colour."),
  })
  .describe("Colour filter: a hue (plus optional shade), or a hex code.");

export type ColourArgs = z.infer<typeof colourInputSchema>;

/** One applied-filter entry, in the browse tools' `appliedFilters` shape. */
export interface AppliedColourFilter {
  dimension: string;
  id?: number;
  name: string;
  path?: string;
}

export interface ResolvedColour {
  /** The `hex` listing parameter. */
  hex: string;
  applied: AppliedColourFilter[];
}

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** Check the combination before any taxonomy or site work, so a bad call costs nothing. */
export function validateColour(colour: ColourArgs): void {
  const has = (v: unknown) => v !== undefined;
  if (has(colour.hue) && has(colour.hex)) {
    throw new InvalidArgumentsError("colour takes either a hue (with an optional shade) or a hex code, not both.");
  }
  if (!has(colour.hue) && !has(colour.hex)) {
    throw new InvalidArgumentsError("colour needs a hue (e.g. 'Red', with an optional shade) or a hex code (e.g. '#3fa9f5').");
  }
  if (has(colour.shade) && !has(colour.hue)) {
    throw new InvalidArgumentsError("colour.shade goes with a hue; a hex code brings its own shade.");
  }
  if (colour.exact && !has(colour.hex)) throw new InvalidArgumentsError("colour.exact needs a hex code.");
  if (has(colour.hex) && !HEX.test(colour.hex!.trim())) {
    throw new InvalidArgumentsError(`"${colour.hex}" is not a hex colour; use 6 (or 3) hex digits such as '#3fa9f5'.`);
  }
}

/**
 * Build the `hex` parameter. `hue` / `shade` come already resolved from the taxonomy
 * (by `resolveBrowseFilters`); a hex code is looked up on the site unless `exact`, through
 * the tool call's `fetcher` (cached for a day, honours `refresh`).
 */
export async function resolveColour(
  fetcher: SiteFetcher,
  taxonomy: Taxonomy,
  colour: ColourArgs,
  resolved: { hue?: ResolvedFilter; shade?: ResolvedFilter },
): Promise<ResolvedColour> {
  const accent = colour.accentOnly ? 1 : 0;
  const accentApplied: AppliedColourFilter[] = colour.accentOnly
    ? [{ dimension: "colour_accent", id: 1, name: "Accent colours only" }]
    : [];

  if (colour.hex !== undefined) {
    const hex = normaliseHex(colour.hex);
    if (colour.exact) {
      return {
        hex: `${hex}-1-${colour.accentOnly ? 1 : 2}`,
        applied: [{ dimension: "colour_hex", name: `#${hex}` }, ...accentApplied],
      };
    }
    const info = await lookupColour(fetcher, hex);
    const hue = taxonomy.resolve(info.hueId, "colour_hue");
    const shade = taxonomy.resolve(info.shadeId, "colour_shade");
    return { hex: `${hue.id}-${shade.id}-${accent}`, applied: [applied(hue), applied(shade), ...accentApplied] };
  }

  const hue = resolved.hue!;
  const shade = resolved.shade ?? taxonomy.resolve(1, "colour_shade");
  return { hex: `${hue.id}-${shade.id}-${accent}`, applied: [applied(hue), applied(shade), ...accentApplied] };
}

function normaliseHex(input: string): string {
  const digits = HEX.exec(input.trim())![1]!.toLowerCase();
  return digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
}

function applied(f: ResolvedFilter): AppliedColourFilter {
  return { dimension: f.dimension, id: f.id, name: f.name, ...(f.path.length ? { path: f.path.join(" › ") } : {}) };
}
