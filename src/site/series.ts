/**
 * Series filter values. The taxonomy has no series (the homepage carries no series list),
 * so a series NAME is resolved through the site's live search (its `SERIES` rows); an ID
 * is used as is.
 */
import { AmbiguousFilterError, UnknownFilterError, type FilterCandidate } from "../errors.js";
import { normalize, type Taxonomy } from "../taxonomy/taxonomy.js";
import type { SiteFetcher } from "./fetcher.js";
import { searchSite } from "./search.js";

export interface ResolvedSeries {
  id: number;
  /** Unknown when the series was given by ID (the listing page names it). */
  name?: string;
}

const WHAT = "series";

export async function resolveSeries(
  fetcher: SiteFetcher,
  taxonomy: Taxonomy,
  input: string | number,
): Promise<ResolvedSeries> {
  const raw = String(input).trim();
  if (/^\d+$/.test(raw)) return { id: Number(raw) };
  // A line from an ambiguity error, e.g. "Hades (series 167)".
  const listed = /\(\s*(?:series\s+)?(\d+)\s*\)\s*$/i.exec(raw);
  if (listed) return { id: Number(listed[1]) };

  const { series } = await searchSite(fetcher, taxonomy, raw);
  const n = normalize(raw);
  const exact = series.filter((s) => normalize(s.name) === n);
  const hits = exact.length ? exact : series;
  const asCandidate = (s: { id: number; name: string }): FilterCandidate => ({
    dimension: "series",
    id: s.id,
    name: s.name,
    path: [s.name],
  });
  if (hits.length === 1) return { id: hits[0]!.id, name: hits[0]!.name };
  if (hits.length > 1) throw new AmbiguousFilterError(raw, WHAT, hits.map(asCandidate));
  const err = new UnknownFilterError(raw, WHAT, []);
  // list_filters has no series: point at the search tool instead.
  err.message = `No series matches "${raw}" in a gameuidatabase.com search. Use the search tool to find a series and its ID.`;
  throw err;
}
