/**
 * The one mapping from browse-tool filter fields to taxonomy scopes. `list_filters`
 * (`resolve`) and the browse tools (#6) both call `resolveBrowseFilters`, so what
 * list_filters reports is exactly what a browse call will send.
 */
import type { FilterScope, ResolvedFilter, Taxonomy } from "./taxonomy.js";

export type NameOrId = string | number;

export interface BrowseFilterInput {
  screenType?: NameOrId;
  /** Any `tag` dimension (genre, theme, UI style, ...); combined with AND by the site. */
  tags?: NameOrId[];
  platform?: NameOrId;
  sort?: NameOrId;
  /** Colour hue (first field of `hex`). */
  hue?: NameOrId;
  /** Colour shade group (second field of `hex`). */
  shade?: NameOrId;
}

export interface ResolvedBrowseFilters {
  screenType?: ResolvedFilter;
  tags?: ResolvedFilter[];
  platform?: ResolvedFilter;
  sort?: ResolvedFilter;
  hue?: ResolvedFilter;
  shade?: ResolvedFilter;
}

const SINGLE_SCOPES = {
  screenType: "screen_type",
  platform: "platform",
  sort: "sort",
  hue: "colour_hue",
  shade: "colour_shade",
} as const satisfies Record<string, FilterScope>;

/** Resolve every given field; throws the first `AmbiguousFilterError` / `UnknownFilterError`. */
export function resolveBrowseFilters(taxonomy: Taxonomy, input: BrowseFilterInput): ResolvedBrowseFilters {
  const out: ResolvedBrowseFilters = {};
  for (const [field, scope] of Object.entries(SINGLE_SCOPES) as [keyof typeof SINGLE_SCOPES, FilterScope][]) {
    const value = input[field];
    if (value !== undefined) out[field] = taxonomy.resolve(value, scope);
  }
  if (input.tags) out.tags = input.tags.map((t) => taxonomy.resolve(t, "tag"));
  return out;
}
