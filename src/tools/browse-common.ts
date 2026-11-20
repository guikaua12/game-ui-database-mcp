/**
 * What browse_screens and browse_games share: the filter input schema, resolving filters to a
 * canonical `ListingQuery`, and echoing the applied filters. Pagination (`cursor`, `limit`) is in
 * browse-pagination.ts; colour (#8) plugs in here.
 */
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { InvalidArgumentsError } from "../errors.js";
import type { SiteFetcher } from "../site/fetcher.js";
import type { ListingQuery } from "../site/listing.js";
import { canonicalTags } from "../site/listing.js";
import { resolveSeries, type ResolvedSeries } from "../site/series.js";
import { resolveBrowseFilters, type NameOrId } from "../taxonomy/browse-filters.js";
import type { ResolvedFilter } from "../taxonomy/taxonomy.js";
import { colourInputSchema, resolveColour, validateColour, type ResolvedColour } from "./browse-colour.js";

const nameOrId = z.union([z.string().trim().min(1), z.number().int().nonnegative()]);

export const browseInputSchema = {
  screenType: z
    .union([nameOrId, z.array(nameOrId)])
    .optional()
    .describe(
      "ONE screen type, by name or ID (e.g. 'Inventory: Browse', 'Pause', 71, or a group such as 904 " +
        "'All Gameplay & HUDs'). The site filters by a single screen type: run one query per type.",
    ),
  tags: z
    .array(nameOrId)
    .optional()
    .describe(
      "Tag filters by name or ID, combined with AND: genre, theme, game aesthetic, camera, age rating, " +
        "controls & display, UI style, UI elements, patterns, materials, video animations (e.g. ['RPG', 'Fantasy']).",
    ),
  platform: nameOrId.optional().describe("One platform: PC & Console, Mobile & Tablet, Retro Handheld, VR, Playdate."),
  series: nameOrId.optional().describe("One series, by ID or name (a name is looked up with the site's search)."),
  colour: colourInputSchema.optional(),
  text: z.string().trim().min(1).optional().describe("Text that appears inside the screenshots (OCR), e.g. 'Respawn'."),
  sort: nameOrId
    .optional()
    .describe("A-Z (default), Z-A, Recently Added, Release Date (Newest), Release Date (Oldest), Meta Score."),
  videosFirst: z.boolean().optional().describe("Put videos first. Reorders the listing; it does not filter to videos."),
  cursor: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "nextCursor from a previous result of the same tool, to get the next items. The cursor carries the " +
        "whole query: the filter arguments are ignored when it is given.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Return at most this many items (1-50; the site pages by 50). nextCursor continues after them."),
  refresh: z.boolean().optional().describe("Skip cached data and ask the site again."),
};

const browseArgs = z.object(browseInputSchema);
export type BrowseArgs = z.infer<typeof browseArgs>;

export const appliedFilterSchema = z.object({
  dimension: z
    .string()
    .describe("Taxonomy dimension (colour_hue and colour_shade included), or 'series', 'colour_hex', 'colour_accent', 'text', 'videos_first'."),
  id: z.number().int().optional().describe("Site ID (absent for text)."),
  name: z.string(),
  path: z.string().optional().describe("Menu path, for taxonomy values."),
});
export type AppliedFilter = z.infer<typeof appliedFilterSchema>;

export interface ResolvedBrowse {
  query: Omit<ListingQuery, "set">;
  /** Applied filters; the series name is filled in from the listing page when given by ID. */
  applied(seriesNameFromPage?: string): AppliedFilter[];
}

/** Resolve every filter (names or IDs) and build the canonical listing query. */
/** `fetcher`: the tool call's `ctx.fetcher.forCall({ refresh })` (a series name is looked up with search). */
export async function resolveBrowse(
  ctx: ServerContext,
  args: BrowseArgs,
  fetcher: SiteFetcher = ctx.fetcher,
): Promise<ResolvedBrowse> {
  const screenTypes = args.screenType === undefined ? [] : [args.screenType].flat();
  const listedIds = screenTypes.flatMap((s) => (typeof s === "string" && /^\s*\d+(\s*,\s*\d+)+\s*$/.test(s) ? s.split(",") : [s]));
  if (listedIds.length > 1) {
    throw new InvalidArgumentsError(
      `browse takes ONE screen type, got ${listedIds.length} (${listedIds.map((s) => JSON.stringify(s)).join(", ")}). ` +
        "gameuidatabase.com filters by a single screen type; run one query per screen type.",
    );
  }

  if (args.colour) validateColour(args.colour);

  const taxonomy = await ctx.taxonomy.get();
  const r = resolveBrowseFilters(taxonomy, {
    ...(listedIds[0] !== undefined ? { screenType: listedIds[0] as NameOrId } : {}),
    ...(args.tags?.length ? { tags: args.tags } : {}),
    ...(args.platform !== undefined ? { platform: args.platform } : {}),
    ...(args.sort !== undefined ? { sort: args.sort } : {}),
    ...(args.colour?.hue !== undefined ? { hue: args.colour.hue } : {}),
    ...(args.colour?.shade !== undefined ? { shade: args.colour.shade } : {}),
  });
  const series: ResolvedSeries | undefined =
    args.series !== undefined ? await resolveSeries(fetcher, taxonomy, args.series) : undefined;
  const colour: ResolvedColour | undefined = args.colour ? await resolveColour(fetcher, taxonomy, args.colour, r) : undefined;

  const tags = r.tags ? uniqueById(r.tags).sort((a, b) => a.id - b.id) : [];
  const query: Omit<ListingQuery, "set"> = {};
  if (r.screenType) query.scrn = r.screenType.id;
  if (r.sort && r.sort.id !== 0) query.sort = r.sort.id;
  if (args.videosFirst) query.vid = true;
  if (r.platform) query.plat = r.platform.id;
  if (series) query.series = series.id;
  if (tags.length) query.tags = canonicalTags(tags.map((t) => t.id));
  if (colour) query.hex = colour.hex;
  if (args.text) query.text = args.text;

  return {
    query,
    applied(seriesNameFromPage) {
      const out: AppliedFilter[] = [];
      if (r.screenType) out.push(taxonomyFilter(r.screenType));
      out.push(...tags.map(taxonomyFilter));
      if (r.platform) out.push(taxonomyFilter(r.platform));
      if (series) out.push({ dimension: "series", id: series.id, name: series.name ?? seriesNameFromPage ?? `ID ${series.id}` });
      if (colour) out.push(...colour.applied);
      if (args.text) out.push({ dimension: "text", name: args.text });
      if (args.videosFirst) out.push({ dimension: "videos_first", id: 1, name: "Videos first" });
      if (r.sort) out.push(taxonomyFilter(r.sort));
      return out;
    },
  };
}

function taxonomyFilter(f: ResolvedFilter): AppliedFilter {
  return { dimension: f.dimension, id: f.id, name: f.name, ...(f.path.length ? { path: f.path.join(" › ") } : {}) };
}

function uniqueById(filters: ResolvedFilter[]): ResolvedFilter[] {
  return filters.filter((f, i) => filters.findIndex((g) => g.id === f.id) === i);
}

export function formatApplied(applied: AppliedFilter[]): string {
  if (!applied.length) return "no filters";
  return applied
    .map((f) => (f.id === undefined ? `${f.dimension} "${f.name}"` : `${f.name} [${f.dimension} ${f.id}]`))
    .join(", ");
}
