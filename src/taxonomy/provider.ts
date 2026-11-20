/**
 * Where the taxonomy comes from. Tools ask `ctx.taxonomy.get()` and never import a
 * snapshot directly.
 *
 * The server uses `liveTaxonomyProvider`: the bundled snapshot counts as a taxonomy cache
 * entry fetched on its `capturedAt` date. Once that is 7 days old (`CACHE_TTL_MS.taxonomy`),
 * the next `get()` reads the homepage filter menus through the fetcher's cache (type
 * `taxonomy`: one homepage request per 7 days, shared across restarts) and overlays them on
 * the bundled snapshot (overlay.ts). If that fails for any reason (site unreachable or
 * blocking, changed markup, implausibly few values) it silently keeps the bundled snapshot,
 * logs one line to stderr and tries again after `RETRY_AFTER_FAILURE_MS`.
 *
 * Results cached by other tools (search filters, game tags, inspector visual tags) keep the
 * labels they were parsed with until they expire or are refreshed.
 */
import { CACHE_TTL_MS } from "../cache/disk-cache.js";
import type { Clock, SiteFetcher } from "../site/fetcher.js";
import { HOMEPAGE_URL, assertPlausible, parseHomepageMenus, type HomepageMenus } from "./homepage.js";
import { overlayHomepageMenus } from "./overlay.js";
import { BUNDLED_SNAPSHOT } from "./snapshot.js";
import { Taxonomy } from "./taxonomy.js";
import type { TaxonomySnapshot } from "./types.js";

export interface TaxonomyProvider {
  get(): Promise<Taxonomy>;
}

/** After a failed refresh, the bundled snapshot is used for this long before trying again. */
export const RETRY_AFTER_FAILURE_MS = 6 * 60 * 60 * 1000;

let bundled: Taxonomy | undefined;

/** The taxonomy shipped with the package. */
export function bundledTaxonomy(): Taxonomy {
  return (bundled ??= Taxonomy.fromSnapshot(BUNDLED_SNAPSHOT));
}

export function bundledTaxonomyProvider(): TaxonomyProvider {
  return { get: async () => bundledTaxonomy() };
}

/** Fetch and parse the homepage menus; throws unless they are plausible next to `base`. */
export async function loadHomepageMenus(fetcher: SiteFetcher, clock: Clock, base: TaxonomySnapshot): Promise<HomepageMenus> {
  const fetchedAt = clock.now();
  const menus = parseHomepageMenus(await fetcher.getHtml(HOMEPAGE_URL), fetchedAt);
  assertPlausible(menus, base);
  return menus;
}

export interface LiveTaxonomyDeps {
  /** The server-wide fetcher (never a tool call's view: `refresh`/`stale` don't apply here). */
  fetcher: SiteFetcher;
  clock: Clock;
  /** Defaults to the bundled snapshot. */
  base?: TaxonomySnapshot;
  /** Defaults to one line on stderr. */
  log?: (message: string) => void;
}

export function liveTaxonomyProvider(deps: LiveTaxonomyDeps): TaxonomyProvider {
  const base = deps.base ?? BUNDLED_SNAPSHOT;
  const baseTaxonomy = deps.base ? Taxonomy.fromSnapshot(deps.base) : bundledTaxonomy();
  const log = deps.log ?? ((message: string) => console.error(`[game-ui-database-mcp] ${message}`));
  const ttl = CACHE_TTL_MS.taxonomy;
  let current: { taxonomy: Taxonomy; validUntil: number } | undefined;
  let pending: Promise<Taxonomy> | undefined;

  async function refresh(): Promise<Taxonomy> {
    const now = deps.clock.now();
    try {
      const menus = await deps.fetcher.cached("taxonomy", HOMEPAGE_URL, () => loadHomepageMenus(deps.fetcher, deps.clock, base));
      const taxonomy = Taxonomy.fromSnapshot(overlayHomepageMenus(base, menus).snapshot);
      const validUntil = menus.fetchedAt + ttl;
      // An expired entry served because the site is unreachable: use it, retry later.
      current = { taxonomy, validUntil: validUntil > now ? validUntil : now + RETRY_AFTER_FAILURE_MS };
    } catch (err) {
      log(
        `Could not refresh the filter taxonomy from ${HOMEPAGE_URL}; using the bundled snapshot ` +
          `(${base.capturedAt}). ${err instanceof Error ? err.message : String(err)}`,
      );
      current = { taxonomy: baseTaxonomy, validUntil: now + RETRY_AFTER_FAILURE_MS };
    }
    return current.taxonomy;
  }

  return {
    async get() {
      const now = deps.clock.now();
      if (current && now < current.validUntil) return current.taxonomy;
      if (!current) {
        const baseValidUntil = Date.parse(base.capturedAt) + ttl;
        if (now < baseValidUntil) {
          current = { taxonomy: baseTaxonomy, validUntil: baseValidUntil };
          return current.taxonomy;
        }
      }
      pending ??= refresh().finally(() => {
        pending = undefined;
      });
      return pending;
    },
  };
}
